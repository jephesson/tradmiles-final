import { listSocios } from "@/lib/emissores";
import { getSessionServer } from "@/lib/auth-server";
// app/api/funcionarios/route.ts
import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { parsePixCadastro } from "@/lib/inter/pix-key";
import { parseWhatsappInput } from "@/lib/whatsapp";
import { countCedentesByOwner, serializeCedenteBreakdown } from "@/lib/cedentes/ownerCounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

type Role = "admin" | "staff";

const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

function noCacheHeaders() {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
    Pragma: "no-cache",
    Expires: "0",
    "Surrogate-Control": "no-store",
  };
}

function onlyDigits(v: string) {
  return (v || "").replace(/\D+/g, "").slice(0, 11);
}

function slugifyId(v: string) {
  return (v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9. _-]/g, "")
    .replace(/\s+/g, ".")
    .replace(/-+/g, "-");
}

// =========================
// GET /api/funcionarios
// =========================
export async function GET(req: Request) {
  try {
    // Emissor só precisa dos sócios (dono do cartão da taxa), sem CPF/PIX.
    const sess = await getSessionServer().catch(() => null);
    if (sess?.role === "emissor") {
      const socios = await listSocios(sess.team);
      return NextResponse.json({
        ok: true,
        data: socios.map((u) => ({ id: u.id, name: u.name, login: u.login, role: "staff", isActive: true })),
      });
    }

    const users = await prisma.user.findMany({
      where: { role: { notIn: ["socio", "emissor"] } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        login: true,
        name: true,
        cpf: true,
        employeeId: true, // ✅
        pixTipo: true,
        chavePix: true,
        whatsapp: true,
        role: true,
        team: true,
        isActive: true,
        totpEnabled: true,
        createdAt: true,
        employeeInvite: { select: { code: true, isActive: true } },
      },
    });

    const breakdowns = await countCedentesByOwner(users.map((u) => u.id));

    const data = users.map((u) => ({
      id: u.id,
      name: u.name,
      login: u.login,
      cpf: u.cpf,
      employeeId: u.employeeId ?? null,
      pixTipo: u.pixTipo ?? null,
      chavePix: u.chavePix ?? null,
      whatsapp: u.whatsapp ?? null,
      team: u.team,
      role: u.role,
      isActive: u.isActive,
      totpEnabled: u.totpEnabled,
      createdAt: u.createdAt,
      inviteCode: u.employeeInvite?.code ?? null,
      _count: serializeCedenteBreakdown(breakdowns.get(u.id)!),
    }));

    // ?comEmissores=1 (Nova venda): emissores ativos, para atribuir a venda a eles.
    const comEmissores = new URL(req.url).searchParams.get("comEmissores") === "1";
    const emissores = comEmissores
      ? await prisma.user.findMany({
          where: { role: "emissor", isActive: true, ...(sess?.team ? { team: sess.team } : {}) },
          orderBy: { name: "asc" },
          select: { id: true, name: true, login: true },
        })
      : undefined;

    return NextResponse.json({ ok: true, data, emissores }, { headers: noCacheHeaders() });
  } catch (e: any) {
    console.error("Erro /api/funcionarios:", e);
    return NextResponse.json(
      { ok: false, error: e?.message || "Erro ao listar funcionários" },
      { status: 500, headers: noCacheHeaders() }
    );
  }
}

// =========================
// POST /api/funcionarios
// (CRIA SÓ O USUÁRIO - SEM CONVITE)
// =========================
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));

    const login = norm(body?.login);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const cpf = typeof body?.cpf === "string" ? onlyDigits(body.cpf) : "";
    const employeeIdRaw = typeof body?.employeeId === "string" ? body.employeeId.trim() : "";
    const employeeId = slugifyId(employeeIdRaw);

    const email = typeof body?.email === "string" ? body.email.trim() : null;
    const team = typeof body?.team === "string" && body.team.trim() ? body.team.trim() : "@vias_aereas";
    const role: Role = body?.role === "admin" ? "admin" : "staff";
    const password = typeof body?.password === "string" ? body.password : "";

    if (!login || !name || !password) {
      return NextResponse.json(
        { ok: false, error: "Informe login, nome e senha." },
        { status: 400, headers: noCacheHeaders() }
      );
    }

    if (!employeeId) {
      return NextResponse.json(
        { ok: false, error: "Informe o ID do funcionário (ex: eduarda.freitas)." },
        { status: 400, headers: noCacheHeaders() }
      );
    }

    if (password.trim().length < 6) {
      return NextResponse.json(
        { ok: false, error: "Senha deve ter pelo menos 6 caracteres." },
        { status: 400, headers: noCacheHeaders() }
      );
    }

    const pix = parsePixCadastro(body);
    if (!pix.ok) {
      return NextResponse.json({ ok: false, error: pix.error }, { status: 400, headers: noCacheHeaders() });
    }

    const wa = parseWhatsappInput(body?.whatsapp);
    if (!wa.ok) {
      return NextResponse.json({ ok: false, error: wa.error }, { status: 400, headers: noCacheHeaders() });
    }

    const exists = await prisma.user.findUnique({ where: { login } });
    if (exists) {
      return NextResponse.json(
        { ok: false, error: "Já existe um usuário com esse login." },
        { status: 409, headers: noCacheHeaders() }
      );
    }

    // se employeeId for @unique no prisma, já vai garantir; mas tratamos erro também
    const user = await prisma.user.create({
      data: {
        login,
        name,
        cpf: cpf ? cpf : null,
        employeeId, // ✅
        email,
        team,
        role,
        passwordHash: sha256(password),
        whatsapp: wa.value,
        ...(pix.skip ? {} : { pixTipo: pix.pixTipo, chavePix: pix.chavePix }),
      },
      select: {
        id: true,
        name: true,
        login: true,
        cpf: true,
        employeeId: true,
        pixTipo: true,
        chavePix: true,
        whatsapp: true,
        team: true,
        role: true,
        createdAt: true,
      },
    });

    return NextResponse.json(
      {
        ok: true,
        data: {
          ...user,
          inviteCode: null, // ✅ convite só no editar
        },
      },
      { status: 201, headers: noCacheHeaders() }
    );
  } catch (e: any) {
    console.error("Erro POST /api/funcionarios:", e);

    // erro de unique
    if (e?.code === "P2002") {
      const target = Array.isArray(e?.meta?.target) ? e.meta.target.join(", ") : String(e?.meta?.target || "");
      const msg =
        target.includes("employeeId") ? "Esse ID já está em uso." :
        target.includes("login") ? "Esse login já está em uso." :
        "Campo único já está em uso.";
      return NextResponse.json({ ok: false, error: msg }, { status: 409, headers: noCacheHeaders() });
    }

    return NextResponse.json(
      { ok: false, error: e?.message || "Erro ao criar funcionário" },
      { status: 500, headers: noCacheHeaders() }
    );
  }
}
