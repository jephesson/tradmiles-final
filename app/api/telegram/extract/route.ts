import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth-server";
import { resolveTelegramCreds, teamTelegram } from "@/lib/telegram/account";
import {
  emissionExtractInstructions,
  type TelegramEmission,
} from "@/lib/telegram/emission";
import { mapTelegramError, readTelegramMessages } from "@/lib/telegram/mtproto";
import { extractPassengersFromImages } from "@/lib/documents/extractWithVision";
import {
  formatPassengersForSale,
  mergePassengerTexts,
  dedupePassengerText,
} from "@/lib/documents/formatPassengerBlock";
import { parsePassengerTextWithFallback } from "@/lib/latam/interpretPassengersWithAI";
import {
  mergeParsedFlights,
  parseTelegramEmission,
  parseTelegramEmissionFromImages,
} from "@/lib/telegram/parseEmission";
import { parseSaleFromEmission } from "@/lib/telegram/parseSaleFromEmission";

import { getFillSession, setFillSession } from "@/lib/latam/fillSessionStore";
import {
  collapseDuplicatePassengers,
  formatParsedPassengerText,
  parsePassengerText,
  sortPassengersAdultChildInfant,
} from "@/lib/latam/parsePassengerText";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  let sess;
  try {
    sess = await requireSession();
  } catch {
    return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const chatId = String(body?.chatId || "").trim();
  const accessHash = String(body?.accessHash || "").trim();
  const existingText = String(body?.existingText || "");
  /** Etapa 1 da Nova venda: também tira programa, milhas, milheiro e passageiros da ordem. */
  const wantSale = body?.wantSale === true;
  const emission = (body?.emission || {}) as TelegramEmission;
  const expectedCount = Math.max(
    0,
    Math.trunc(Number(emission?.expectedCount ?? body?.expectedCount) || 0)
  );
  const messageIds = Array.isArray(body?.messageIds)
    ? (body.messageIds as unknown[]).map((x) => Math.trunc(Number(x))).filter((n) => n > 0)
    : [];
  if (!chatId) {
    return NextResponse.json({ ok: false, error: "Escolha uma conversa." }, { status: 400 });
  }

  const row = await teamTelegram(sess.team);
  if (!row || row.status !== "CONNECTED" || !row.sessionEnc) {
    return NextResponse.json({ ok: false, error: "Conecte o Telegram com o código primeiro." }, { status: 400 });
  }

  try {
    const creds = await resolveTelegramCreds(sess.team);
    if (!creds) {
      return NextResponse.json({ ok: false, error: "Telegram sem app configurado." }, { status: 400 });
    }
    const { result, sessionEnc } = await readTelegramMessages(
      row.sessionEnc,
      chatId,
      messageIds,
      creds,
      accessHash
    );
    if (sessionEnc !== row.sessionEnc) {
      await prisma.telegramAccount.update({ where: { id: row.id }, data: { sessionEnc } });
    }
    if (messageIds.length && !result.texts.length && !result.images.length) {
      return NextResponse.json(
        {
          ok: false,
          error: "Não trouxe o conteúdo das mensagens marcadas. Abra a conversa de novo e tente outra vez.",
        },
        { status: 400 }
      );
    }

    // Sem "aprendizado" com extrações antigas: elas são salvas sem revisão e ensinavam a IA a
    // repetir erros (passageiro faltando, "ADT" no sobrenome). A leitura vale só pelo texto.
    const emissionHint = emissionExtractInstructions(emission);

    const chatText = result.texts.join("\n\n").trim();
    const salePromise = wantSale
      ? parseSaleFromEmission({ text: chatText, images: result.images }).catch((e) => {
          console.error("telegram sale:", e);
          return null;
        })
      : Promise.resolve(null);
    const [parsedChat, fromVision] = await Promise.all([
      chatText
        ? parsePassengerTextWithFallback(chatText, null, { expectedCount, emissionHint, alwaysAi: true })
        : Promise.resolve({ passengers: [] }),
      result.images.length ? parseTelegramEmissionFromImages(result.images) : Promise.resolve(null),
    ]);

    let visionPassengers: Awaited<ReturnType<typeof extractPassengersFromImages>>["passengers"] = [];
    if (result.images.length && !fromVision?.passengers.length && !parsedChat.passengers.length) {
      try {
        const vision = await extractPassengersFromImages(result.images, emissionHint);
        visionPassengers = vision.passengers;
      } catch (e) {
        console.error("telegram vision docs:", e);
      }
    }

    const fromChat = parsedChat.passengers.length
      ? formatParsedPassengerText(parsedChat.passengers)
      : "";
    const fromImages = formatPassengersForSale(visionPassengers);

    const combined = [chatText, fromImages].filter(Boolean).join("\n\n");
    const fromText = await parseTelegramEmission(combined, emission);
    const flight = mergeParsedFlights(fromVision, fromText);

    // Uma lista só. O parser de voo lê o mesmo chat e devolveria as mesmas pessoas.
    const passengerText = dedupePassengerText(
      fromChat ||
        fromImages ||
        flight?.passengerText ||
        chatText ||
        ""
    ).trim();
    const merged = existingText.trim()
      ? mergePassengerTexts(existingText, passengerText)
      : passengerText;
    if (!merged.trim() && !flight?.origin && !flight?.destination) {
      return NextResponse.json(
        { ok: false, error: "Não achei voo nem passageiro desta emissão nas mensagens marcadas." },
        { status: 400 }
      );
    }

    const sale = await salePromise;

    // Deixa a extensão da LATAM pronta já com os passageiros e o voo lidos agora.
    // O cartão escolhido antes continua; o assistente da venda grava de novo ao chegar na extensão.
    try {
      const paxForExt = collapseDuplicatePassengers(
        (parsedChat.passengers.length
          ? parsedChat.passengers
          : parsePassengerText(passengerText, null, flight?.outbound || null)
        ).filter((p) => p.firstName && p.birthDate)
      );
      if (paxForExt.length) {
        const prev = await getFillSession(sess.id);
        await setFillSession({
          userId: sess.id,
          team: sess.team,
          useExtension: true,
          passengers: sortPassengersAdultChildInfant(paxForExt, flight?.outbound || null),
          paymentCardId: prev?.paymentCardId ?? null,
          saleHint: null,
          context: {
            source: "telegram",
            saleKey: null,
            origin: flight?.origin || null,
            destination: flight?.destination || null,
            outbound: flight?.outbound || null,
            inbound: flight?.inbound || null,
            outboundDep: flight?.outboundDep || null,
            outboundArr: flight?.outboundArr || null,
            inboundDep: flight?.inboundDep || null,
            inboundArr: flight?.inboundArr || null,
            preparedAt: new Date().toISOString(),
            preparedBy: sess.login,
          },
        });
      }
    } catch (e) {
      console.error("telegram → extensão:", e);
    }

    return NextResponse.json({
      ok: true,
      sale,
      mergedText: merged,
      extractedText: passengerText,
      chatSnippet: chatText.slice(0, 4000),
      textPassengers: Boolean(fromChat),
      imageCount: result.images.length,
      flight: flight
        ? {
            origin: flight.origin,
            destination: flight.destination,
            outbound: flight.outbound,
            inbound: flight.inbound,
            trip: flight.trip,
            adt: flight.adt,
            chd: flight.chd,
            inf: flight.inf,
            outboundDep: flight.outboundDep || "",
            outboundArr: flight.outboundArr || "",
            inboundDep: flight.inboundDep || "",
            inboundArr: flight.inboundArr || "",
          }
        : null,
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: mapTelegramError(e) }, { status: 400 });
  }
}
