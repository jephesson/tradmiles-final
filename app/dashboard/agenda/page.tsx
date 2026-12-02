"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Lock,
  Plus,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { cn } from "@/lib/cn";
import {
  SHIFT_WINDOWS,
  type ShiftKind,
  addDaysISO,
  classifyShift,
  isWeekendISO,
} from "@/lib/agenda/shifts";
import { officialHolidayName } from "@/lib/agenda/holidays";
import {
  AGENDA_CHANGED_EVENT,
  AgendaSwapPanel,
  SwapRequestForm,
} from "@/components/AgendaSwapRequests";

type ViewMode = "MES" | "SEMANA" | "DIA";

type Member = {
  id: string;
  name: string;
  login: string;
  colorHex: string; // "#RRGGBB"
};

type AgendaEvent = {
  id: string;
  type: "SHIFT" | "ABSENCE";
  dateBR: string;     // "DD/MM/AAAA"
  dateISO: string;    // "YYYY-MM-DD"
  startMin: number;
  endMin: number;
  startHHMM: string;
  endHHMM: string;
  note: string;
  user: { id: string; name: string; login: string };
};

type AgendaHoliday = {
  dateISO: string;
  dateBR: string;
  name: string;
  validated: boolean;
};

type AgendaGap = {
  dateISO: string;
  dateBR: string;
  kind: "MANHA" | "TARDE" | "NOITE";
  startMin: number;
  endMin: number;
  startHHMM: string;
  endHHMM: string;
  label: string;
};

type FillMonth = {
  ym: string;
  label: string;
  defaultOpen: boolean;
  adminLocked: boolean | null;
  openForTeam: boolean;
  openForYou: boolean;
};

type FillState = {
  current: FillMonth;
  next: FillMonth;
  canToggle: boolean;
};

function pad2(n: number) {
  return String(n).padStart(2, "0");
}
function brMonthFromDate(d: Date) {
  const mm = pad2(d.getMonth() + 1);
  const yyyy = d.getFullYear();
  return `${mm}/${yyyy}`;
}
function ymFromBrMonth(mmYYYY: string) {
  const [mm, yyyy] = mmYYYY.split("/");
  return `${yyyy}-${mm}`;
}
function daysInYM(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  // último dia do mês
  return new Date(Date.UTC(y, m, 0, 12, 0, 0)).getUTCDate();
}
function isoFromYMD(y: number, m: number, d: number) {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}
function brFromISO(iso: string) {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}
function isoFromBR(br: string) {
  const [d, m, y] = br.split("/");
  return `${y}-${m}-${d}`;
}
function weekdaySunIndexUTC(iso: string) {
  // 0 = Sunday ... 6 = Saturday
  const dt = new Date(`${iso}T12:00:00.000Z`);
  return dt.getUTCDay();
}
function hexToRgba(hex: string, a: number) {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}
function todayISOBrLocal() {
  const n = new Date();
  return isoFromYMD(n.getFullYear(), n.getMonth() + 1, n.getDate());
}
const WEEKDAY_SHORT = ["D", "S", "T", "Q", "Q", "S", "S"];
const WEEKDAY_LONG = [
  "Domingo",
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado",
];

function EventChip({
  ev,
  memberColor,
  onPick,
  compact,
  mine,
  name,
}: {
  ev: AgendaEvent;
  memberColor: Map<string, string>;
  onPick: (ev: AgendaEvent) => void;
  compact?: boolean;
  mine?: boolean;
  name?: string;
}) {
  const color = ev.type === "ABSENCE" ? "#EF4444" : memberColor.get(ev.user.id) || "#111827";
  const who = mine ? "Você" : name || ev.user.name;
  const allDay = ev.startMin === 0 && ev.endMin === 1440;
  const time = ev.type === "ABSENCE" && allDay ? "Dia todo" : `${ev.startHHMM}–${ev.endHHMM}`;
  const full = `${ev.type === "ABSENCE" ? "Ausência · " : ""}${time} · ${ev.user.name}`;
  return (
    <button
      type="button"
      className={cn(
        "flex w-full items-center gap-1.5 rounded-md text-left leading-tight transition hover:brightness-95",
        compact ? "px-1.5 py-1 text-[11px]" : "px-2.5 py-1.5 text-sm",
        mine && ev.type !== "ABSENCE" ? "font-semibold ring-1 ring-teal-500" : "font-medium"
      )}
      style={{ backgroundColor: hexToRgba(color, ev.type === "ABSENCE" ? 0.12 : 0.16), borderLeft: `3px solid ${color}` }}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onPick(ev);
      }}
      title={ev.note ? `${full}\n\n${ev.note}` : full}
    >
      <span className="min-w-0 truncate">
        {ev.type === "ABSENCE" ? <span className="text-red-700">Falta · </span> : null}
        <span className="tabular-nums text-slate-600">{time}</span>{" "}
        <span className="text-slate-900">{who}</span>
      </span>
    </button>
  );
}

export default function AgendaPage() {
  const [view, setView] = useState<ViewMode>("MES");
  const [mesBR, setMesBR] = useState(() => brMonthFromDate(new Date()));
  const ym = useMemo(() => ymFromBrMonth(mesBR), [mesBR]);

  const [loading, setLoading] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  const [events, setEvents] = useState<AgendaEvent[]>([]);
  const [gaps, setGaps] = useState<AgendaGap[]>([]);
  const [holidays, setHolidays] = useState<AgendaHoliday[]>([]);
  const [canValidateHolidays, setCanValidateHolidays] = useState(false);
  const [fill, setFill] = useState<FillState | null>(null);
  const [fillBusy, setFillBusy] = useState<string | null>(null);
  const [meId, setMeId] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);

  const [selectedISO, setSelectedISO] = useState<string>(() => {
    const now = new Date();
    return isoFromYMD(now.getFullYear(), now.getMonth() + 1, now.getDate());
  });

  async function load() {
    setLoading(true);
    try {
      const [y, m] = ym.split("-").map(Number);
      const first = isoFromYMD(y, m, 1);
      const last = isoFromYMD(y, m, daysInYM(ym));
      const deDt = new Date(`${first}T12:00:00.000Z`);
      deDt.setUTCDate(deDt.getUTCDate() - 7);
      const ateDt = new Date(`${last}T12:00:00.000Z`);
      ateDt.setUTCDate(ateDt.getUTCDate() + 7);
      const de = brFromISO(deDt.toISOString().slice(0, 10));
      const ate = brFromISO(ateDt.toISOString().slice(0, 10));
      const res = await fetch(
        `/api/agenda?de=${encodeURIComponent(de)}&ate=${encodeURIComponent(ate)}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (!json?.ok) throw new Error(json?.error || "Erro ao carregar agenda.");

      setMembers(json.data.members || []);
      setEvents(json.data.events || []);
      setGaps(json.data.gaps || []);
      setHolidays(json.data.holidays || []);
      setCanValidateHolidays(!!json.data.canValidateHolidays);
      setFill(json.data.fill || null);
      setMeId(json.data.meId || "");
      setIsAdmin(!!json.data.isAdmin);
    } catch (e: any) {
      alert(e?.message || "Erro ao carregar.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mesBR]);

  // troca aceita (aqui ou no pop-up) muda a agenda
  useEffect(() => {
    const onChange = () => void load();
    window.addEventListener(AGENDA_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(AGENDA_CHANGED_EVENT, onChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mesBR]);

  function prevMonth() {
    const [mm, yyyy] = mesBR.split("/").map(Number);
    const dt = new Date(yyyy, mm - 2, 1);
    setMesBR(brMonthFromDate(dt));
    setSelectedISO(isoFromYMD(dt.getFullYear(), dt.getMonth() + 1, 1));
  }
  function nextMonth() {
    const [mm, yyyy] = mesBR.split("/").map(Number);
    const dt = new Date(yyyy, mm, 1);
    setMesBR(brMonthFromDate(dt));
    setSelectedISO(isoFromYMD(dt.getFullYear(), dt.getMonth() + 1, 1));
  }

  const eventsByISO = useMemo(() => {
    const map = new Map<string, AgendaEvent[]>();
    for (const e of events) {
      const arr = map.get(e.dateISO) || [];
      arr.push(e);
      map.set(e.dateISO, arr);
    }
    for (const [k, arr] of map) {
      arr.sort((a, b) => a.startMin - b.startMin);
      map.set(k, arr);
    }
    return map;
  }, [events]);

  const memberColor = useMemo(() => {
    const m = new Map<string, string>();
    for (const u of members) m.set(u.id, u.colorHex);
    return m;
  }, [members]);

  const holidayByISO = useMemo(() => {
    const m = new Map<string, AgendaHoliday>();
    for (const h of holidays) m.set(h.dateISO, h);
    return m;
  }, [holidays]);

  async function toggleHoliday(iso: string, validated: boolean) {
    if (isWeekendISO(iso)) return;
    try {
      const res = await fetch("/api/agenda/holidays", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dateISO: iso, validated }),
      });
      const json = await res.json();
      if (!json?.ok) throw new Error(json?.error || "Falha ao validar feriado.");
      await load();
    } catch (e: any) {
      alert(e?.message || "Falha ao validar feriado.");
    }
  }

  const gapsByISO = useMemo(() => {
    const map = new Map<string, AgendaGap[]>();
    for (const g of gaps) {
      const arr = map.get(g.dateISO) || [];
      arr.push(g);
      map.set(g.dateISO, arr);
    }
    return map;
  }, [gaps]);

  function applyShift(kind: ShiftKind) {
    const w = SHIFT_WINDOWS[kind];
    setFormShift(kind);
    const start = `${String(Math.floor(w.startMin / 60)).padStart(2, "0")}:${String(w.startMin % 60).padStart(2, "0")}`;
    const end = w.endMin === 1440 ? "00:00" : `${String(Math.floor(w.endMin / 60)).padStart(2, "0")}:${String(w.endMin % 60).padStart(2, "0")}`;
    setFormStart(start);
    setFormEnd(end);
  }

  // ===== Modal cadastro =====
  const [modalOpen, setModalOpen] = useState(false);
  const [formType, setFormType] = useState<"SHIFT" | "ABSENCE">("SHIFT");
  const [formDateBR, setFormDateBR] = useState(() => brFromISO(selectedISO));
  const [formAllDay, setFormAllDay] = useState(false);
  const [formShift, setFormShift] = useState<ShiftKind>("MANHA");
  const [formStart, setFormStart] = useState("08:00");
  const [formEnd, setFormEnd] = useState("13:00");
  const [formNote, setFormNote] = useState("");

  // para troca/editar/excluir
  const [activeEvent, setActiveEvent] = useState<AgendaEvent | null>(null);

  useEffect(() => {
    setFormDateBR(brFromISO(selectedISO));
  }, [selectedISO]);

  // semana/dia andando para outro mês: carrega aquele mês
  useEffect(() => {
    const m = selectedISO.slice(0, 7);
    if (m !== ym) setMesBR(`${m.slice(5, 7)}/${m.slice(0, 4)}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedISO]);

  const viewedFill =
    fill?.current.ym === ym ? fill.current : fill?.next.ym === ym ? fill.next : null;
  const canFillView = viewedFill ? viewedFill.openForYou : false;

  async function setMonthLocked(monthYm: string, locked: boolean) {
    setFillBusy(monthYm);
    try {
      const res = await fetch("/api/agenda/fill-lock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ym: monthYm, locked }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error || "Falha ao alterar preenchimento.");
      await load();
    } catch (e: any) {
      alert(e?.message || "Erro ao alterar preenchimento.");
    } finally {
      setFillBusy(null);
    }
  }

  function fillOpenFor(iso: string) {
    const m = iso.slice(0, 7);
    const f = fill?.current.ym === m ? fill.current : fill?.next.ym === m ? fill.next : null;
    return !!f?.openForYou;
  }

  function openCreate(dateISO: string, pre?: { kind?: ShiftKind; start?: string; end?: string }) {
    if (!fillOpenFor(dateISO)) {
      alert("O cadastro deste mês não está liberado.");
      return;
    }
    setSelectedISO(dateISO);
    setFormDateBR(brFromISO(dateISO));
    setFormType("SHIFT");
    setFormAllDay(false);
    setFormNote("");
    applyShift(pre?.kind || "MANHA");
    if (pre?.start) setFormStart(pre.start);
    if (pre?.end) setFormEnd(pre.end);
    setModalOpen(true);
  }

  async function createEvent() {
    try {
      const payload: any = {
        type: formType,
        date: formDateBR,
        note: formNote,
      };

      if (formType === "ABSENCE" && formAllDay) {
        payload.allDay = true;
      } else {
        payload.start = formStart;
        payload.end = formEnd;
      }

      const res = await fetch("/api/agenda", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (!json?.ok) throw new Error(json?.error || "Falha ao cadastrar.");

      setModalOpen(false);
      await load();
    } catch (e: any) {
      alert(e?.message || "Erro ao cadastrar.");
    }
  }

  async function deleteEvent(id: string) {
    if (!confirm("Excluir este item da agenda?")) return;
    try {
      const res = await fetch(`/api/agenda?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const json = await res.json();
      if (!json?.ok) throw new Error(json?.error || "Falha ao excluir.");
      setActiveEvent(null);
      await load();
    } catch (e: any) {
      alert(e?.message || "Erro ao excluir.");
    }
  }

  async function swapEvent(id: string, toUserId: string) {
    try {
      const res = await fetch(`/api/agenda?id=${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ swapToUserId: toUserId }),
      });
      const json = await res.json();
      if (!json?.ok) throw new Error(json?.error || "Falha ao trocar.");
      setActiveEvent(null);
      await load();
    } catch (e: any) {
      alert(e?.message || "Erro ao trocar.");
    }
  }

  async function setColor(userId: string, colorHex: string) {
    try {
      const res = await fetch("/api/agenda/colors", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, colorHex }),
      });
      const json = await res.json();
      if (!json?.ok) throw new Error(json?.error || "Falha ao salvar cor.");
      await load();
    } catch (e: any) {
      alert(e?.message || "Erro ao salvar cor.");
    }
  }

  // ===== Views =====
  const monthDays = useMemo(() => {
    const total = daysInYM(ym);
    const [yStr, mStr] = ym.split("-");
    const y = Number(yStr);
    const m = Number(mStr);

    const firstISO = isoFromYMD(y, m, 1);
    const offset = weekdaySunIndexUTC(firstISO); // quantos vazios antes do dia 1 (domingo=0)
    const cells: Array<{ iso: string | null; day: number | null }> = [];

    for (let i = 0; i < offset; i++) cells.push({ iso: null, day: null });
    for (let d = 1; d <= total; d++) {
      const iso = isoFromYMD(y, m, d);
      cells.push({ iso, day: d });
    }
    // completa para 6 linhas (42 células) p/ ficar visual
    while (cells.length < 42) cells.push({ iso: null, day: null });
    return cells;
  }, [ym]);

  const todayIso = todayISOBrLocal();
  const alertEndIso = addDaysISO(todayIso, 6);
  const alertGaps = useMemo(
    () => gaps.filter((g) => g.dateISO >= todayIso && g.dateISO <= alertEndIso),
    [gaps, todayIso, alertEndIso]
  );

  const shortName = useMemo(() => {
    const firsts = new Map<string, number>();
    for (const m of members) {
      const f = (m.name || m.login).trim().split(/\s+/)[0] || m.login;
      firsts.set(f, (firsts.get(f) || 0) + 1);
    }
    return (u: { name: string; login: string }) => {
      const parts = (u.name || u.login).trim().split(/\s+/);
      const f = parts[0] || u.login;
      if ((firsts.get(f) || 0) > 1 && parts[1]) return `${f} ${parts[1][0]}.`;
      return f;
    };
  }, [members]);

  const myUpcoming = useMemo(
    () =>
      events
        .filter((e) => e.user.id === meId && e.dateISO >= todayIso)
        .sort((a, b) => (a.dateISO === b.dateISO ? a.startMin - b.startMin : a.dateISO < b.dateISO ? -1 : 1))
        .slice(0, 6),
    [events, meId, todayIso]
  );
  const myMonthMinutes = useMemo(
    () =>
      events
        .filter((e) => e.user.id === meId && e.type === "SHIFT" && e.dateISO.startsWith(ym))
        .reduce((acc, e) => acc + (e.endMin - e.startMin), 0),
    [events, meId, ym]
  );
  const monthTitle = useMemo(() => {
    const [y, m] = ym.split("-").map(Number);
    const name = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("pt-BR", {
      month: "long",
      timeZone: "UTC",
    });
    return `${name.charAt(0).toUpperCase()}${name.slice(1)} de ${y}`;
  }, [ym]);
  const isCurrentMonth = ym === todayIso.slice(0, 7);

  function goToday() {
    setMesBR(brMonthFromDate(new Date()));
    setSelectedISO(todayIso);
  }

  function holidayFor(iso: string): AgendaHoliday | null {
    const h = holidayByISO.get(iso);
    if (h) return h;
    const name = officialHolidayName(iso);
    return name ? { dateISO: iso, dateBR: brFromISO(iso), name, validated: false } : null;
  }

  const fillNotice =
    viewedFill && !viewedFill.openForYou
      ? viewedFill.openForTeam
        ? null
        : `Cadastro de ${viewedFill.label} bloqueado pelo admin. Você ainda vê a agenda, mas não pode marcar horários.`
      : !viewedFill
        ? "Este mês não está aberto para cadastro (só o mês atual e o próximo)."
        : null;

  const activeIsMine = !!activeEvent && activeEvent.user.id === meId;
  const canRemoveActive = !!activeEvent && (activeIsMine || isAdmin);

  return (
    <div className="min-h-0 space-y-4 sm:space-y-5">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm sm:p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 ring-1 ring-teal-100">
            <CalendarDays className="h-5 w-5 text-teal-700" aria-hidden />
          </div>
          <div className="mr-2">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Agenda da equipe</div>
            <div className="text-lg font-bold tracking-tight text-slate-900">{monthTitle}</div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50"
              onClick={prevMonth}
              aria-label="Mês anterior"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              className={cn(
                "h-9 rounded-xl border px-3 text-sm font-semibold transition",
                isCurrentMonth && selectedISO === todayIso
                  ? "border-slate-200 bg-slate-50 text-slate-500"
                  : "border-slate-200 bg-white text-slate-800 hover:bg-slate-50"
              )}
              onClick={goToday}
            >
              Hoje
            </button>
            <button
              type="button"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50"
              onClick={nextMonth}
              aria-label="Próximo mês"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          {loading && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              Carregando…
            </span>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="inline-flex w-full rounded-xl border border-slate-200/90 bg-slate-100/80 p-1 sm:w-auto">
            {(
              [
                ["MES", "Mês"],
                ["SEMANA", "Semana"],
                ["DIA", "Dia"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={cn(
                  "flex-1 rounded-lg px-3.5 py-1.5 text-sm font-semibold transition sm:flex-none",
                  view === k
                    ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80"
                    : "text-slate-600 hover:text-slate-900"
                )}
                onClick={() => setView(k)}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={!canFillView}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
            onClick={() => openCreate(selectedISO)}
          >
            <Plus className="h-4 w-4" aria-hidden />
            Marcar meu horário
          </button>
        </div>
      </div>

      {fillNotice ? (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden />
          {fillNotice}
        </div>
      ) : null}

      <AgendaSwapPanel />

      {/* Resumo: meus turnos + vagas */}
      <div className="grid gap-3 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <UserRound className="h-4 w-4 text-teal-700" aria-hidden />
                Meus próximos horários
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Clique para ver detalhes ou pedir troca.
              </p>
            </div>
            <div className="text-right">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">No mês</div>
              <div className="text-sm font-bold tabular-nums text-slate-900">{fmtHours(myMonthMinutes)}</div>
            </div>
          </div>
          {myUpcoming.length ? (
            <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
              {myUpcoming.map((ev) => (
                <li key={ev.id}>
                  <button
                    type="button"
                    onClick={() => setActiveEvent(ev)}
                    className="flex w-full items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-left transition hover:border-teal-300 hover:bg-teal-50/50"
                  >
                    <span
                      className="h-8 w-1 shrink-0 rounded-full"
                      style={{ backgroundColor: ev.type === "ABSENCE" ? "#EF4444" : memberColor.get(ev.user.id) || "#0f766e" }}
                    />
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-slate-500">
                        {ev.dateISO === todayIso ? "Hoje" : WEEKDAY_LONG[weekdaySunIndexUTC(ev.dateISO)]} ·{" "}
                        {ev.dateBR.slice(0, 5)}
                      </span>
                      <span className="block text-sm font-bold tabular-nums text-slate-900">
                        {ev.type === "ABSENCE"
                          ? ev.startMin === 0 && ev.endMin === 1440
                            ? "Ausência · dia inteiro"
                            : `Ausência · ${ev.startHHMM}–${ev.endHHMM}`
                          : `${ev.startHHMM}–${ev.endHHMM} · ${shiftLabel(ev)}`}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 rounded-xl border border-dashed border-slate-200 px-3 py-4 text-center text-sm text-slate-500">
              Você não tem horários marcados {isCurrentMonth ? "daqui pra frente" : "neste período"}.
            </p>
          )}
        </section>

        <section
          className={cn(
            "rounded-2xl border p-4 shadow-sm",
            alertGaps.length ? "border-amber-200 bg-amber-50/70" : "border-emerald-200 bg-emerald-50/60"
          )}
        >
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            {alertGaps.length ? (
              <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden />
            )}
            {alertGaps.length ? `Horários sem ninguém (próximos 7 dias): ${alertGaps.length}` : "Próximos 7 dias cobertos"}
          </div>
          <p className="mt-0.5 text-xs text-slate-600">
            {alertGaps.length
              ? "Qualquer pessoa da equipe pode pegar. Clique em um horário para se escalar."
              : "Todos os turnos da semana já têm alguém escalado."}
          </p>
          {alertGaps.length ? (
            <ul className="mt-3 grid max-h-48 gap-1.5 overflow-y-auto sm:grid-cols-2 [scrollbar-width:thin]">
              {alertGaps.map((g, i) => (
                <li key={`${g.dateISO}-${g.kind}-${g.startHHMM}-${i}`}>
                  <button
                    type="button"
                    disabled={!fillOpenFor(g.dateISO)}
                    onClick={() => openCreate(g.dateISO, { kind: g.kind, start: g.startHHMM, end: g.endHHMM })}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-dashed border-amber-300 bg-white px-3 py-2 text-left transition hover:border-amber-400 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-amber-800">
                        {g.dateISO === todayIso ? "Hoje" : WEEKDAY_LONG[weekdaySunIndexUTC(g.dateISO)]} ·{" "}
                        {g.dateBR.slice(0, 5)} · {g.label}
                      </span>
                      <span className="block text-sm font-bold tabular-nums text-slate-900">
                        {g.startHHMM}–{g.endHHMM}
                      </span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-500 px-2 py-1 text-[11px] font-bold text-white">
                      <Plus className="h-3 w-3" /> Pegar
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      </div>

      {/* Calendário */}
      {view === "MES" && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm sm:p-4">
          <Legend />

          {/* Celular: mini calendário + lista do dia */}
          <div className="grid grid-cols-7 gap-1 pb-2 pt-3 text-center text-[11px] font-bold uppercase tracking-wider text-slate-400 lg:hidden">
            {WEEKDAY_SHORT.map((d, i) => (
              <div key={`${d}-${i}`}>{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1 lg:hidden">
            {monthDays.map((c, idx) => {
              if (!c.iso) return <div key={idx} className="min-h-12" />;
              const dayEvents = eventsByISO.get(c.iso) || [];
              const dayGaps = gapsByISO.get(c.iso) || [];
              const isSelected = selectedISO === c.iso;
              const isToday = c.iso === todayIso;
              const weekend = isWeekendISO(c.iso);
              const holiday = holidayFor(c.iso);
              const mine = dayEvents.some((e) => e.user.id === meId);
              return (
                <button
                  key={c.iso}
                  type="button"
                  onClick={() => setSelectedISO(c.iso!)}
                  className={cn(
                    "relative flex min-h-12 flex-col items-center justify-center rounded-xl px-0.5 py-1 text-xs font-bold tabular-nums",
                    holiday ? "bg-sky-100 text-sky-950" : weekend ? "bg-violet-50 text-violet-950" : "text-slate-800",
                    isToday && "bg-teal-600 text-white",
                    isSelected && "ring-2 ring-teal-500 ring-offset-1"
                  )}
                >
                  {c.day}
                  <span className="mt-1 flex h-1.5 items-center justify-center gap-0.5">
                    {mine ? <span className="h-1.5 w-1.5 rounded-full bg-teal-500 ring-1 ring-white" /> : null}
                    {dayGaps.length > 0 ? <span className="h-1.5 w-1.5 rounded-full bg-amber-400" /> : null}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-3 lg:hidden">
            <DayPanel
              iso={selectedISO}
              todayIso={todayIso}
              holiday={holidayFor(selectedISO)}
              events={eventsByISO.get(selectedISO) || []}
              gaps={gapsByISO.get(selectedISO) || []}
              memberColor={memberColor}
              meId={meId}
              shortName={shortName}
              canFill={fillOpenFor(selectedISO)}
              onPick={setActiveEvent}
              onCreate={(pre) => openCreate(selectedISO, pre)}
            />
          </div>

          {/* Computador: mês inteiro */}
          <div className="hidden grid-cols-7 gap-2 pb-2 pt-3 text-center text-xs font-bold uppercase tracking-wider text-slate-400 lg:grid">
            {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>
          <div className="hidden grid-cols-7 gap-2 lg:grid">
            {monthDays.map((c, idx) => {
              if (!c.iso) {
                if (idx >= 35 && monthDays.slice(35).every((x) => !x.iso)) return null;
                return <div key={idx} className="min-h-[8.5rem] rounded-xl bg-slate-50/50" />;
              }
              const dayEvents = eventsByISO.get(c.iso) || [];
              const dayGaps = gapsByISO.get(c.iso) || [];
              const isSelected = selectedISO === c.iso;
              const isToday = c.iso === todayIso;
              const isPast = c.iso < todayIso;
              const weekend = isWeekendISO(c.iso);
              const holiday = holidayFor(c.iso);
              const canFillDay = fillOpenFor(c.iso) && !isPast;

              return (
                <div
                  key={c.iso}
                  className={cn(
                    "group flex min-h-[8.5rem] cursor-pointer flex-col rounded-xl border p-1.5 transition",
                    holiday
                      ? "border-sky-200 bg-sky-50"
                      : weekend
                        ? "border-violet-100 bg-violet-50/60"
                        : "border-slate-200/80 bg-white",
                    isPast && "opacity-60 hover:opacity-100",
                    isToday && "border-teal-400 ring-1 ring-teal-400",
                    isSelected && !isToday && "ring-2 ring-slate-300"
                  )}
                  onClick={() => setSelectedISO(c.iso!)}
                  onDoubleClick={() => {
                    setSelectedISO(c.iso!);
                    setView("DIA");
                  }}
                >
                  <div className="mb-1 flex items-center justify-between gap-1 px-0.5">
                    <span
                      className={cn(
                        "flex h-6 min-w-[1.5rem] items-center justify-center rounded-full px-1 text-xs font-bold tabular-nums",
                        isToday ? "bg-teal-600 text-white" : holiday ? "text-sky-900" : "text-slate-700"
                      )}
                    >
                      {c.day}
                    </span>
                    {canFillDay ? (
                      <button
                        type="button"
                        className="inline-flex h-6 items-center gap-0.5 rounded-lg px-1.5 text-[11px] font-semibold text-teal-700 opacity-0 transition hover:bg-teal-50 group-hover:opacity-100"
                        onClick={(e) => {
                          e.stopPropagation();
                          openCreate(c.iso!);
                        }}
                        aria-label="Marcar horário neste dia"
                      >
                        <Plus className="h-3.5 w-3.5" /> Marcar
                      </button>
                    ) : null}
                  </div>

                  <div className="min-h-0 flex-1 space-y-1 overflow-y-auto [scrollbar-width:thin]">
                    {holiday ? (
                      <div className="rounded-md bg-sky-200/70 px-1.5 py-0.5 text-[10px] font-semibold text-sky-950" title={holiday.name}>
                        <div className="truncate">
                          {holiday.name}
                          {weekend ? "" : holiday.validated ? " · C1 +50%" : ""}
                        </div>
                        {!weekend && canValidateHolidays ? (
                          <button
                            type="button"
                            className="mt-0.5 w-full rounded border border-sky-400/80 bg-white px-1 py-0.5 text-[10px] font-semibold text-sky-900 hover:bg-sky-50"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleHoliday(c.iso!, !holiday.validated);
                            }}
                          >
                            {holiday.validated ? "Remover validação" : "Validar C1 +50%"}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                    {dayEvents.map((ev) => (
                      <EventChip
                        key={ev.id}
                        ev={ev}
                        memberColor={memberColor}
                        onPick={setActiveEvent}
                        compact
                        mine={ev.user.id === meId}
                        name={shortName(ev.user)}
                      />
                    ))}
                    {dayGaps.map((g, i) => (
                      <button
                        key={`${g.kind}-${g.startHHMM}-${i}`}
                        type="button"
                        disabled={!canFillDay}
                        onClick={(e) => {
                          e.stopPropagation();
                          openCreate(c.iso!, { kind: g.kind, start: g.startHHMM, end: g.endHHMM });
                        }}
                        className="flex w-full items-center gap-1 rounded-md border border-dashed border-amber-300 bg-amber-50 px-1.5 py-0.5 text-left text-[10px] font-semibold text-amber-900 transition enabled:hover:bg-amber-100 disabled:cursor-default"
                        title={canFillDay ? "Clique para pegar este horário" : `${g.label} ${g.startHHMM}–${g.endHHMM}`}
                      >
                        <Plus className="h-3 w-3 shrink-0" />
                        <span className="truncate">
                          Vago {g.startHHMM.slice(0, 5)}–{g.endHHMM.slice(0, 5)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-3 hidden text-[11px] text-slate-500 lg:block">
            Dica: passe o mouse no dia e clique em “Marcar”, ou clique num horário vago para pegá-lo. Dois cliques no dia abrem a visão do dia.
          </p>
        </div>
      )}

      {view !== "MES" && (
        <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                onClick={() => setSelectedISO(addDaysISO(selectedISO, view === "SEMANA" ? -7 : -1))}
                aria-label="Anterior"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  {view === "SEMANA" ? "Semana" : WEEKDAY_LONG[weekdaySunIndexUTC(selectedISO)]}
                </div>
                <div className="text-base font-bold text-slate-900">
                  {view === "SEMANA" ? weekRangeLabel(selectedISO) : brFromISO(selectedISO)}
                  {view === "DIA" && selectedISO === todayIso ? " · hoje" : ""}
                </div>
              </div>
              <button
                type="button"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                onClick={() => setSelectedISO(addDaysISO(selectedISO, view === "SEMANA" ? 7 : 1))}
                aria-label="Próximo"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <Legend />
          </div>

          {view === "DIA" ? (
            <DayPanel
              iso={selectedISO}
              todayIso={todayIso}
              holiday={holidayFor(selectedISO)}
              events={eventsByISO.get(selectedISO) || []}
              gaps={gapsByISO.get(selectedISO) || []}
              memberColor={memberColor}
              meId={meId}
              shortName={shortName}
              canFill={fillOpenFor(selectedISO)}
              onPick={setActiveEvent}
              onCreate={(pre) => openCreate(selectedISO, pre)}
              canValidateHolidays={canValidateHolidays}
              onToggleHoliday={(v) => toggleHoliday(selectedISO, v)}
              large
            />
          ) : (
            <WeekHourGrid
              selectedISO={selectedISO}
              todayIso={todayIso}
              eventsByISO={eventsByISO}
              gapsByISO={gapsByISO}
              memberColor={memberColor}
              holidayFor={holidayFor}
              meId={meId}
              shortName={shortName}
              fillOpenFor={fillOpenFor}
              onPick={(ev) => setActiveEvent(ev)}
              onCreate={(iso, pre) => openCreate(iso, pre)}
              onJump={(iso) => {
                setSelectedISO(iso);
                setView("DIA");
              }}
            />
          )}
        </div>
      )}

      {/* Equipe, cores e liberação do mês */}
      <details className="group rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="text-sm font-semibold text-slate-900">Equipe e cores</span>
            <span className="flex -space-x-1">
              {members.slice(0, 12).map((m) => (
                <span
                  key={m.id}
                  className="h-3.5 w-3.5 rounded-full ring-2 ring-white"
                  style={{ backgroundColor: m.colorHex }}
                  title={m.name}
                />
              ))}
            </span>
            {fill && isAdmin ? (
              <span className="hidden text-xs text-slate-500 sm:inline">· liberar ou bloquear meses</span>
            ) : null}
          </div>
          <ChevronDown className="h-4 w-4 text-slate-400 transition group-open:rotate-180" />
        </summary>
        <div className="space-y-4 border-t border-slate-100 px-4 py-4">
          {fill ? (
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Cadastro dos meses</div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Este mês e o próximo. Sem trava do admin, o próximo abre 10 dias antes do dia 1.
                {fill.canToggle ? " Você libera ou bloqueia para a equipe; admin sempre pode cadastrar." : ""}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {[fill.current, fill.next].map((m) => {
                  const teamOpen = m.openForTeam;
                  const busy = fillBusy === m.ym;
                  return (
                    <div
                      key={m.ym}
                      className={cn(
                        "flex items-center gap-3 rounded-xl border px-3 py-2",
                        teamOpen ? "border-emerald-200 bg-emerald-50/70" : "border-amber-200 bg-amber-50/80"
                      )}
                    >
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{m.label}</div>
                        <div className="text-[11px] text-slate-600">
                          {teamOpen ? "Aberto para a equipe" : "Fechado para a equipe"}
                        </div>
                      </div>
                      {fill.canToggle ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setMonthLocked(m.ym, teamOpen)}
                          className={cn(
                            "rounded-lg px-2.5 py-1 text-xs font-semibold disabled:opacity-60",
                            teamOpen
                              ? "border border-amber-300 bg-white text-amber-900 hover:bg-amber-50"
                              : "border border-emerald-300 bg-white text-emerald-900 hover:bg-emerald-50"
                          )}
                        >
                          {busy ? "…" : teamOpen ? "Bloquear" : "Liberar"}
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Cor de cada pessoa</div>
            <div className="mt-2 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
              {members.map((m) => (
                <label
                  key={m.id}
                  className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-1.5"
                  title="Clique para mudar a cor"
                >
                  <input
                    type="color"
                    value={m.colorHex}
                    onChange={(e) => setColor(m.id, e.target.value)}
                    className="h-6 w-6 shrink-0 cursor-pointer appearance-none overflow-hidden rounded-full border-0 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0"
                  />
                  <span className="min-w-0 truncate text-sm font-medium text-slate-800">
                    {m.name}
                    {m.id === meId ? <span className="ml-1 text-xs font-semibold text-teal-700">(você)</span> : null}
                  </span>
                </label>
              ))}
            </div>
          </div>
        </div>
      </details>

      {/* Modal cadastro */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-slate-200/80 bg-white p-5 shadow-2xl sm:rounded-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-lg font-bold text-slate-900">
                  {formType === "SHIFT" ? "Marcar meu horário" : "Avisar ausência"}
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  {(() => {
                    const iso = formDateBR.length === 10 ? isoFromBR(formDateBR) : "";
                    return iso && /^\d{4}-\d{2}-\d{2}$/.test(iso)
                      ? `${WEEKDAY_LONG[weekdaySunIndexUTC(iso)]}, ${formDateBR}`
                      : "Escolha a data";
                  })()}
                </p>
              </div>
              <button
                type="button"
                className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                onClick={() => setModalOpen(false)}
                aria-label="Fechar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
              {(
                [
                  ["SHIFT", "Vou trabalhar"],
                  ["ABSENCE", "Vou faltar"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  className={cn(
                    "rounded-lg px-3 py-2 text-sm font-semibold transition",
                    formType === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
                  )}
                  onClick={() => setFormType(k)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="mt-4 space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Dia</label>
              <input
                type="date"
                value={formDateBR.length === 10 ? isoFromBR(formDateBR) : ""}
                onChange={(e) => e.target.value && setFormDateBR(brFromISO(e.target.value))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2.5 text-sm font-medium outline-none transition focus:border-teal-400 focus:bg-white focus:ring-2 focus:ring-teal-500/20"
              />
            </div>

            {formType === "ABSENCE" && (
              <label className="mt-4 flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2.5 text-sm font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={formAllDay}
                  onChange={(e) => setFormAllDay(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
                O dia inteiro
              </label>
            )}

            {!(formType === "ABSENCE" && formAllDay) && (
              <>
                {formType === "SHIFT" && (
                  <div className="mt-4 space-y-1.5">
                    <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Turno</div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {(
                        [
                          ["MANHA", "Manhã", "08–13"],
                          ["TARDE", "Tarde", "13–18"],
                          ["NOITE", "Noite", "18–00"],
                          ["LIVRE", "Madrugada", "00–08"],
                        ] as const
                      ).map(([k, label, hours]) => (
                        <button
                          key={k}
                          type="button"
                          className={cn(
                            "rounded-xl border px-2 py-2 text-center transition",
                            formShift === k
                              ? "border-teal-500 bg-teal-50 text-teal-900 ring-1 ring-teal-500"
                              : "border-slate-200 bg-white text-slate-700 hover:border-teal-300"
                          )}
                          onClick={() => applyShift(k)}
                        >
                          <div className="text-sm font-semibold">{label}</div>
                          <div className="text-[11px] tabular-nums text-slate-500">{hours}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Das</label>
                    <input
                      type="time"
                      value={formStart}
                      onChange={(e) => setFormStart(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-teal-400 focus:ring-2 focus:ring-teal-500/20"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Até</label>
                    <input
                      type="time"
                      value={formEnd}
                      onChange={(e) => setFormEnd(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-teal-400 focus:ring-2 focus:ring-teal-500/20"
                    />
                  </div>
                </div>
                {formType === "SHIFT" ? (
                  <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                    Pode ajustar para ficar só parte do turno (ex.: 14:30–18:00). O horário precisa caber no turno escolhido.
                  </p>
                ) : null}
              </>
            )}

            <div className="mt-4 space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Observação (opcional)
              </label>
              <textarea
                value={formNote}
                onChange={(e) => setFormNote(e.target.value)}
                className="min-h-[64px] w-full resize-y rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-400 focus:ring-2 focus:ring-teal-500/20"
                placeholder={formType === "ABSENCE" ? "Ex.: consulta médica às 15h" : "Ex.: fico até mais tarde se precisar"}
              />
            </div>

            <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                onClick={() => setModalOpen(false)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700"
                onClick={createEvent}
              >
                {formType === "SHIFT" ? "Marcar horário" : "Salvar ausência"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Detalhes do horário */}
      {activeEvent && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-slate-200/80 bg-white p-5 shadow-2xl sm:rounded-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span
                  className="h-10 w-1.5 rounded-full"
                  style={{
                    backgroundColor:
                      activeEvent.type === "ABSENCE" ? "#EF4444" : memberColor.get(activeEvent.user.id) || "#0f766e",
                  }}
                />
                <div>
                  <div className="text-lg font-bold text-slate-900">
                    {activeEvent.type === "ABSENCE"
                      ? "Ausência"
                      : `${activeEvent.startHHMM}–${activeEvent.endHHMM} · ${shiftLabel(activeEvent)}`}
                  </div>
                  <div className="text-sm text-slate-600">
                    {WEEKDAY_LONG[weekdaySunIndexUTC(activeEvent.dateISO)]}, {activeEvent.dateBR} ·{" "}
                    <span className="font-semibold text-slate-800">
                      {activeIsMine ? "Você" : activeEvent.user.name}
                    </span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                onClick={() => setActiveEvent(null)}
                aria-label="Fechar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {activeEvent.type === "ABSENCE" && activeEvent.startMin === 0 && activeEvent.endMin === 1440 ? (
              <p className="mt-3 text-sm text-slate-600">Dia inteiro.</p>
            ) : null}
            {activeEvent.note ? (
              <div className="mt-3 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-sm text-slate-800">
                {activeEvent.note}
              </div>
            ) : null}

            {activeEvent.type === "SHIFT" && meId && activeEvent.dateISO >= todayISOBrLocal() ? (
              <div className="mt-5">
                <SwapRequestForm
                  key={activeEvent.id}
                  event={activeEvent}
                  meId={meId}
                  members={members}
                  onDone={() => setActiveEvent(null)}
                />
              </div>
            ) : null}

            {isAdmin ? (
              <details className="mt-4 rounded-xl border border-slate-100 bg-white">
                <summary className="cursor-pointer px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                  Passar direto para outra pessoa (admin)
                </summary>
                <div className="flex flex-wrap gap-2 px-4 pb-4">
                  {members
                    .filter((m) => m.id !== activeEvent.user.id)
                    .map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className="inline-flex max-w-full items-center gap-1.5 truncate rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-1.5 text-left text-xs font-semibold text-slate-800 transition hover:border-teal-300 hover:bg-teal-50/60"
                        onClick={() => swapEvent(activeEvent.id, m.id)}
                        title={`Trocar para ${m.name}`}
                      >
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: m.colorHex }} />
                        {shortName(m)}
                      </button>
                    ))}
                </div>
              </details>
            ) : null}

            <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
              {canRemoveActive ? (
                <button
                  type="button"
                  className="mr-auto inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-50"
                  onClick={() => deleteEvent(activeEvent.id)}
                >
                  <Trash2 className="h-4 w-4" />
                  Remover da agenda
                </button>
              ) : null}
              <button
                type="button"
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                onClick={() => setActiveEvent(null)}
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function fmtHours(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`;
}

function shiftLabel(ev: { startMin: number; endMin: number }) {
  const k = classifyShift(ev.startMin, ev.endMin);
  return k ? SHIFT_WINDOWS[k].label.replace(" (liberada)", "") : "Horário livre";
}

function mondayOf(iso: string) {
  const dt = new Date(`${iso}T12:00:00.000Z`);
  const day = dt.getUTCDay();
  dt.setUTCDate(dt.getUTCDate() + (day === 0 ? -6 : 1 - day));
  return dt.toISOString().slice(0, 10);
}

function weekRangeLabel(iso: string) {
  const mon = mondayOf(iso);
  const sun = addDaysISO(mon, 6);
  return `${brFromISO(mon).slice(0, 5)} a ${brFromISO(sun).slice(0, 5)}`;
}

function Legend() {
  const item = (cls: string, label: string) => (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("h-3 w-3 rounded", cls)} />
      {label}
    </span>
  );
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-medium text-slate-600">
      {item("bg-teal-500", "Seus horários")}
      {item("border border-dashed border-amber-400 bg-amber-50", "Vago (clique para pegar)")}
      {item("bg-red-200", "Ausência")}
      {item("bg-violet-100", "Fim de semana (C1 +50%)")}
      {item("bg-sky-200", "Feriado")}
    </div>
  );
}

type Prefill = { kind?: ShiftKind; start?: string; end?: string };

function DayPanel({
  iso,
  todayIso,
  holiday,
  events,
  gaps,
  memberColor,
  meId,
  shortName,
  canFill,
  onPick,
  onCreate,
  canValidateHolidays,
  onToggleHoliday,
  large,
}: {
  iso: string;
  todayIso: string;
  holiday: AgendaHoliday | null;
  events: AgendaEvent[];
  gaps: AgendaGap[];
  memberColor: Map<string, string>;
  meId: string;
  shortName: (u: { name: string; login: string }) => string;
  canFill: boolean;
  onPick: (ev: AgendaEvent) => void;
  onCreate: (pre?: Prefill) => void;
  canValidateHolidays?: boolean;
  onToggleHoliday?: (validated: boolean) => void;
  large?: boolean;
}) {
  const weekend = isWeekendISO(iso);
  const isPast = iso < todayIso;
  const bands: Array<{ kind: ShiftKind; label: string; hours: string }> = [
    { kind: "LIVRE", label: "Madrugada", hours: "00–08" },
    { kind: "MANHA", label: "Manhã", hours: "08–13" },
    { kind: "TARDE", label: "Tarde", hours: "13–18" },
    { kind: "NOITE", label: "Noite", hours: "18–00" },
  ];
  const absences = events.filter((e) => e.type === "ABSENCE");
  return (
    <div className="space-y-2">
      {!large ? (
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              {WEEKDAY_LONG[weekdaySunIndexUTC(iso)]}
            </div>
            <div className="text-base font-bold text-slate-900">
              {brFromISO(iso)}
              {iso === todayIso ? " · hoje" : ""}
            </div>
          </div>
          {canFill && !isPast ? (
            <button
              type="button"
              className="inline-flex h-9 items-center gap-1 rounded-xl bg-teal-600 px-3 text-xs font-semibold text-white"
              onClick={() => onCreate()}
            >
              <Plus className="h-3.5 w-3.5" /> Marcar
            </button>
          ) : null}
        </div>
      ) : null}
      {holiday ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sky-100 px-3 py-2 text-xs font-semibold text-sky-950">
          <span>
            Feriado: {holiday.name}
            {weekend ? " · já conta como fim de semana" : holiday.validated ? " · C1 +50% validado" : " · aguardando validação"}
          </span>
          {!weekend && canValidateHolidays && onToggleHoliday ? (
            <button
              type="button"
              className="rounded-lg border border-sky-300 bg-white px-2 py-1 text-[11px] font-semibold text-sky-900 hover:bg-sky-50"
              onClick={() => onToggleHoliday(!holiday.validated)}
            >
              {holiday.validated ? "Remover validação" : "Validar C1 +50%"}
            </button>
          ) : null}
        </div>
      ) : weekend ? (
        <div className="rounded-xl bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-900">
          Fim de semana · C1 +50%
        </div>
      ) : null}
      {absences.length ? (
        <div className="space-y-1">
          {absences.map((ev) => (
            <EventChip key={ev.id} ev={ev} memberColor={memberColor} onPick={onPick} mine={ev.user.id === meId} name={shortName(ev.user)} />
          ))}
        </div>
      ) : null}
      <div className={cn("grid gap-2", large && "sm:grid-cols-2 xl:grid-cols-4")}>
        {bands.map((b) => {
          const w = SHIFT_WINDOWS[b.kind];
          const inBand = events.filter(
            (ev) => ev.type === "SHIFT" && ev.startMin < w.endMin && ev.endMin > w.startMin && (classifyShift(ev.startMin, ev.endMin) === b.kind || ev.startMin >= w.startMin)
          );
          const gBand = gaps.filter((g) => g.kind === b.kind);
          if (b.kind === "LIVRE" && !inBand.length) return null;
          return (
            <div key={b.kind} className="rounded-xl border border-slate-200 bg-slate-50/50 p-2.5">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">
                  {b.label} <span className="font-medium tabular-nums text-slate-400">{b.hours}</span>
                </span>
                {canFill && !isPast ? (
                  <button
                    type="button"
                    className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-teal-700 hover:bg-teal-50"
                    onClick={() => onCreate({ kind: b.kind })}
                  >
                    + Marcar
                  </button>
                ) : null}
              </div>
              <div className="space-y-1">
                {inBand.map((ev) => (
                  <EventChip key={ev.id} ev={ev} memberColor={memberColor} onPick={onPick} mine={ev.user.id === meId} name={shortName(ev.user)} />
                ))}
                {gBand.map((g, i) => (
                  <button
                    key={`${g.startHHMM}-${i}`}
                    type="button"
                    disabled={!canFill || isPast}
                    onClick={() => onCreate({ kind: g.kind, start: g.startHHMM, end: g.endHHMM })}
                    className="flex w-full items-center gap-1.5 rounded-lg border border-dashed border-amber-300 bg-amber-50 px-2.5 py-1.5 text-left text-xs font-semibold text-amber-900 enabled:hover:bg-amber-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Vago {g.startHHMM}–{g.endHHMM}
                    {canFill && !isPast ? <span className="ml-auto text-[11px] font-bold">Pegar</span> : null}
                  </button>
                ))}
                {!inBand.length && !gBand.length ? (
                  <div className="px-1 py-1 text-[11px] text-slate-400">Ninguém marcado</div>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function bandOf(ev: { startMin: number; endMin: number }): ShiftKind {
  const k = classifyShift(ev.startMin, ev.endMin);
  if (k) return k;
  for (const kind of ["LIVRE", "MANHA", "TARDE", "NOITE"] as const) {
    const w = SHIFT_WINDOWS[kind];
    if (ev.startMin >= w.startMin && ev.startMin < w.endMin) return kind;
  }
  return "NOITE";
}

function WeekHourGrid({
  selectedISO,
  todayIso,
  eventsByISO,
  gapsByISO,
  memberColor,
  holidayFor,
  meId,
  shortName,
  fillOpenFor,
  onPick,
  onCreate,
  onJump,
}: {
  selectedISO: string;
  todayIso: string;
  eventsByISO: Map<string, AgendaEvent[]>;
  gapsByISO: Map<string, AgendaGap[]>;
  memberColor: Map<string, string>;
  holidayFor: (iso: string) => AgendaHoliday | null;
  meId: string;
  shortName: (u: { name: string; login: string }) => string;
  fillOpenFor: (iso: string) => boolean;
  onPick: (ev: AgendaEvent) => void;
  onCreate: (iso: string, pre?: Prefill) => void;
  onJump: (iso: string) => void;
}) {
  const mon = mondayOf(selectedISO);
  const days = Array.from({ length: 7 }, (_, i) => addDaysISO(mon, i));
  const bands: Array<{ kind: ShiftKind; label: string; hours: string }> = [
    { kind: "MANHA", label: "Manhã", hours: "08–13" },
    { kind: "TARDE", label: "Tarde", hours: "13–18" },
    { kind: "NOITE", label: "Noite", hours: "18–00" },
  ];
  const hasMadrugada = days.some((iso) =>
    (eventsByISO.get(iso) || []).some((e) => e.type === "SHIFT" && bandOf(e) === "LIVRE")
  );
  if (hasMadrugada) bands.unshift({ kind: "LIVRE", label: "Madrugada", hours: "00–08" });

  return (
    <div className="overflow-x-auto">
      <div className="grid min-w-[60rem] grid-cols-[6rem_repeat(7,minmax(0,1fr))] gap-1.5">
        <div />
        {days.map((iso) => {
          const holiday = holidayFor(iso);
          const weekend = isWeekendISO(iso);
          const isToday = iso === todayIso;
          const absences = (eventsByISO.get(iso) || []).filter((e) => e.type === "ABSENCE");
          return (
            <div
              key={iso}
              className={cn(
                "rounded-xl px-2 py-1.5 text-center",
                holiday ? "bg-sky-100" : weekend ? "bg-violet-50" : "bg-slate-50",
                isToday && "ring-2 ring-teal-400"
              )}
            >
              <button type="button" className="w-full" onClick={() => onJump(iso)} title="Abrir o dia">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  {WEEKDAY_LONG[weekdaySunIndexUTC(iso)].slice(0, 3)}
                </div>
                <div className={cn("text-sm font-bold tabular-nums", isToday ? "text-teal-700" : "text-slate-900")}>
                  {brFromISO(iso).slice(0, 5)}
                </div>
              </button>
              {holiday ? <div className="truncate text-[10px] font-semibold text-sky-900">{holiday.name}</div> : null}
              {absences.length ? (
                <div className="mt-1 space-y-1">
                  {absences.map((ev) => (
                    <EventChip key={ev.id} ev={ev} memberColor={memberColor} onPick={onPick} compact mine={ev.user.id === meId} name={shortName(ev.user)} />
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}

        {bands.map((b) => (
          <Fragment key={b.kind}>
            <div className="flex flex-col justify-center rounded-xl bg-slate-50 px-2 py-2">
              <div className="text-xs font-bold text-slate-700">{b.label}</div>
              <div className="text-[11px] tabular-nums text-slate-400">{b.hours}</div>
            </div>
            {days.map((iso) => {
              const list = (eventsByISO.get(iso) || []).filter((e) => e.type === "SHIFT" && bandOf(e) === b.kind);
              const gBand = (gapsByISO.get(iso) || []).filter((g) => g.kind === b.kind);
              const canFill = fillOpenFor(iso) && iso >= todayIso;
              return (
                <div
                  key={`${b.kind}-${iso}`}
                  className={cn(
                    "group min-h-[4.5rem] space-y-1 rounded-xl border p-1.5",
                    iso < todayIso ? "border-slate-100 bg-slate-50/40 opacity-60" : "border-slate-200 bg-white"
                  )}
                >
                  {list.map((ev) => (
                    <EventChip key={ev.id} ev={ev} memberColor={memberColor} onPick={onPick} compact mine={ev.user.id === meId} name={shortName(ev.user)} />
                  ))}
                  {gBand.map((g, i) => (
                    <button
                      key={`${g.startHHMM}-${i}`}
                      type="button"
                      disabled={!canFill}
                      onClick={() => onCreate(iso, { kind: g.kind, start: g.startHHMM, end: g.endHHMM })}
                      className="flex w-full items-center gap-1 rounded-md border border-dashed border-amber-300 bg-amber-50 px-1.5 py-1 text-left text-[10px] font-semibold text-amber-900 enabled:hover:bg-amber-100"
                    >
                      <Plus className="h-3 w-3 shrink-0" />
                      <span className="truncate">Vago {g.startHHMM}–{g.endHHMM}</span>
                    </button>
                  ))}
                  {canFill ? (
                    <button
                      type="button"
                      onClick={() => onCreate(iso, { kind: b.kind })}
                      className="w-full rounded-md py-0.5 text-[11px] font-semibold text-teal-700 opacity-0 transition hover:bg-teal-50 group-hover:opacity-100"
                    >
                      + Marcar
                    </button>
                  ) : null}
                </div>
              );
            })}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
