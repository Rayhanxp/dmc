import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { compareMoney, subMoney, sumMoney } from "@/lib/money";
import type { PaymentMethod } from "@/lib/payment-methods";

// Owner's monthly settlement (6f, migration 036). Every number comes from SQL (NUMERIC strings); nothing is summed here.
// settlement_statement / remittance_history are security invoker: RLS limits an Institution Admin to its own institution.

const money = (v: unknown) => sumMoney([v as string | number | null | undefined]);
const YM = /^\d{4}-(0[1-9]|1[0-2])$/;

export type SettlementMonth = {
  month: string; opening: string; collections: string; otherIncome: string; income: string; expenses: string; net: string; sent: string;
  closing: string; tagged: string; remaining: string; pendingTagged: string; voids: number; reversals: number; laterTagged: number;
};
export type SettlementTotals = { income: string; expenses: string; net: string; sent: string; tagged: string; remaining: string; pendingTagged: string };
export type Statement = {
  from: string; to: string; opening: string; remainingBefore: string; months: SettlementMonth[]; totals: SettlementTotals;
  available: string; pending: string; canRemit: string;
};

type Raw = Record<string, unknown>;
const toMonth = (m: Raw): SettlementMonth => ({
  month: String(m.month), opening: money(m.opening), collections: money(m.collections), otherIncome: money(m.other_income), income: money(m.income),
  expenses: money(m.expenses), net: money(m.net), sent: money(m.sent), closing: money(m.closing), tagged: money(m.tagged),
  remaining: money(m.remaining), pendingTagged: money(m.pending_tagged),
  voids: Number(m.voids ?? 0), reversals: Number(m.reversals ?? 0), laterTagged: Number(m.later_tagged ?? 0),
});

/** One institution, months `from`…`to` (YYYY-MM, at most 36). */
export async function loadStatement(sb: SupabaseClient, inst: string, from: string, to: string): Promise<Statement> {
  const r = await sb.rpc("settlement_statement", { p_inst: inst, p_from: `${from}-01`, p_to: `${to}-01` });
  if (r.error) throw new Error(`settlement_statement: ${r.error.message}`);
  const d = (r.data ?? {}) as Raw;
  const t = (d.totals ?? {}) as Raw;
  return {
    from: String(d.from), to: String(d.to), opening: money(d.opening), remainingBefore: money(d.remaining_before),
    months: ((d.months ?? []) as Raw[]).map(toMonth),
    totals: { income: money(t.income), expenses: money(t.expenses), net: money(t.net), sent: money(t.sent), tagged: money(t.tagged),
      remaining: money(t.remaining), pendingTagged: money(t.pending_tagged) },
    available: money(d.available), pending: money(d.pending), canRemit: money(d.can_remit),
  };
}

/** Year view: January … December of `year`, or up to this month for the current year. */
export function yearRange(year: number, thisMonth: string): { from: string; to: string } {
  const from = `${year}-01`;
  const dec = `${year}-12`;
  return { from, to: dec < thisMonth ? dec : thisMonth };
}
export const readYear = (raw: string | undefined, thisMonth: string): number => {
  const now = Number(thisMonth.slice(0, 4));
  const y = Math.floor(Number(raw));
  return Number.isFinite(y) && y >= 2020 && y <= now ? y : now;
};

// ───────────────────────── every institution, one month (Super Admin) ─────────────────────────
export type MonthInstRow = {
  id: string; name: string; nameBn: string | null; code: string; status: string;
  opening: string; income: string; expenses: string; net: string; sent: string; closing: string; tagged: string;
  remaining: string; remainingBefore: string; pending: string; pendingTagged: string; corrections: number;
};
export type MonthView = { month: string; rows: MonthInstRow[]; total: Omit<MonthInstRow, "id" | "name" | "nameBn" | "code" | "status" | "remainingBefore" | "pendingTagged" | "corrections"> };

export async function loadSettlementMonth(sb: SupabaseClient, month: string): Promise<MonthView> {
  const r = await sb.rpc("settlement_month", { p_month: `${month}-01` });
  if (r.error) throw new Error(`settlement_month: ${r.error.message}`);
  const d = (r.data ?? {}) as Raw;
  const t = (d.total ?? {}) as Raw;
  return {
    month: String(d.month),
    rows: ((d.rows ?? []) as Raw[]).map((x) => ({
      id: String(x.id), name: String(x.name), nameBn: (x.name_bn as string | null) ?? null, code: String(x.code), status: String(x.status),
      opening: money(x.opening), income: money(x.income), expenses: money(x.expenses), net: money(x.net), sent: money(x.sent),
      closing: money(x.closing), tagged: money(x.tagged), remaining: money(x.remaining), remainingBefore: money(x.remaining_before),
      pending: money(x.pending), pendingTagged: money(x.pending_tagged), corrections: Number(x.corrections ?? 0),
    })),
    total: { opening: money(t.opening), income: money(t.income), expenses: money(t.expenses), net: money(t.net), sent: money(t.sent),
      closing: money(t.closing), tagged: money(t.tagged), remaining: money(t.remaining), pending: money(t.pending) },
  };
}
export const readMonth = (raw: string | undefined, thisMonth: string): string =>
  raw && YM.test(raw) && raw <= thisMonth && raw >= "2020-01" ? raw : thisMonth;

// ───────────────────────── remittance history ─────────────────────────
export const HISTORY_PAGE = 25;
export const HISTORY_STATUSES = ["all", "pending", "approved", "rejected", "reversed"] as const;
export type HistoryStatus = (typeof HISTORY_STATUSES)[number];
export type HistoryParams = { month: string | null; by: "for" | "approved"; status: HistoryStatus; page: number };
const hSchema = z.object({
  hm: z.string().regex(YM).optional().catch(undefined),
  hby: z.enum(["for", "approved"]).catch("for"),
  hst: z.enum(HISTORY_STATUSES).catch("all"),
  hp: z.coerce.number().int().min(1).max(10000).catch(1),
});
/** ?hm=YYYY-MM&hby=for|approved&hst=…&hp= (prefixed so they never clash with the page's own params). */
export function readHistoryParams(raw: Record<string, string | undefined>): HistoryParams {
  const p = hSchema.parse({ hm: raw.hm, hby: raw.hby ?? "for", hst: raw.hst ?? "all", hp: raw.hp ?? 1 });
  return { month: p.hm ?? null, by: p.hby, status: p.hst, page: p.hp };
}
export const historyQuery = (p: HistoryParams, over: Partial<HistoryParams> = {}): Record<string, string | undefined> => {
  const q = { ...p, ...over };
  return { hm: q.month ?? undefined, hby: q.by === "for" ? undefined : q.by, hst: q.status === "all" ? undefined : q.status,
    hp: q.page > 1 ? String(q.page) : undefined };
};

export type HistoryRow = {
  id: string; psNo: string | null; institutionId: string; instCode: string; instName: string; instNameBn: string | null;
  amount: string; forMonth: string; tagged: boolean; method: PaymentMethod | null; reference: string | null; paidOn: string | null;
  note: string | null; status: Exclude<HistoryStatus, "all">; submittedAt: string; approvedAt: string | null; reviewNote: string | null;
  reversedAt: string | null; reversalReason: string | null;
};
export type History = { rows: HistoryRow[]; count: number; totalAmount: string };

export async function loadHistory(sb: SupabaseClient, inst: string | null, p: HistoryParams, limit = HISTORY_PAGE, offset?: number): Promise<History> {
  const r = await sb.rpc("remittance_history", {
    p_inst: inst, p_month: p.month ? `${p.month}-01` : null, p_by: p.by, p_status: p.status,
    p_limit: limit, p_offset: offset ?? (p.page - 1) * limit,
  });
  if (r.error) throw new Error(`remittance_history: ${r.error.message}`);
  const d = (r.data ?? {}) as Raw;
  return {
    count: Number(d.count ?? 0), totalAmount: money(d.total_amount),
    rows: ((d.rows ?? []) as Raw[]).map((x) => ({
      id: String(x.id), psNo: (x.ps_no as string | null) ?? null, institutionId: String(x.institution_id), instCode: String(x.inst_code),
      instName: String(x.inst_name), instNameBn: (x.inst_name_bn as string | null) ?? null, amount: money(x.amount),
      forMonth: String(x.for_month), tagged: Boolean(x.tagged), method: (x.method as PaymentMethod | null) ?? null,
      reference: (x.reference as string | null) ?? null, paidOn: (x.paid_on as string | null) ?? null, note: (x.note as string | null) ?? null,
      status: x.status as HistoryRow["status"], submittedAt: String(x.submitted_at), approvedAt: (x.approved_at as string | null) ?? null,
      reviewNote: (x.review_note as string | null) ?? null, reversedAt: (x.reversed_at as string | null) ?? null,
      reversalReason: (x.reversal_reason as string | null) ?? null,
    })),
  };
}

/** For exports: every page of the filtered history, up to `max` rows (100 per call). */
export async function loadHistoryForExport(sb: SupabaseClient, inst: string | null, p: HistoryParams, max: number): Promise<{ rows: HistoryRow[]; truncated: boolean }> {
  const out: HistoryRow[] = [];
  for (let off = 0; off < max; off += 100) {
    const h = await loadHistory(sb, inst, p, 100, off);
    out.push(...h.rows);
    if (out.length >= h.count) return { rows: out.slice(0, max), truncated: false };
  }
  return { rows: out.slice(0, max), truncated: true };
}

// ───────────────────────── one page's data (statement + one page of history: 2 queries in parallel) ─────────────────────────
/** 6i: the page shows ONE month (default: this month) and lists the months with activity. Both come from one
 *  settlement_statement call over the last 36 months (the function's own limit), so the month picker offers those. */
export const STATEMENT_WINDOW = 36;
export type SettlementPageData = {
  st: Statement; month: string; thisMonth: string; window: string[]; h: History; hp: HistoryParams; months: string[];
};
export async function loadSettlementPage(sb: SupabaseClient, inst: string, raw: Record<string, string | undefined>, thisMonth: string,
  addMonths: (m: string, n: number) => string): Promise<SettlementPageData> {
  const from = addMonths(thisMonth, -(STATEMENT_WINDOW - 1));
  const picked = readMonth(raw.month, thisMonth);
  const month = picked < from ? thisMonth : picked;
  const hp = readHistoryParams(raw);
  const [st, h] = await Promise.all([loadStatement(sb, inst, from, thisMonth), loadHistory(sb, inst, hp)]);
  return { st, month, thisMonth, h, hp, window: Array.from({ length: STATEMENT_WINDOW }, (_, i) => addMonths(thisMonth, -i)),
    months: Array.from({ length: 24 }, (_, i) => addMonths(thisMonth, -i)) };
}

/** A month "has activity" when anything moved in it or for it (display filter only; the CSV keeps every month). */
export function monthHasActivity(m: SettlementMonth): boolean {
  const nz = (v: string) => compareMoney(v, 0) !== 0;
  return nz(m.collections) || nz(m.otherIncome) || nz(m.expenses) || nz(m.sent) || nz(m.tagged) || nz(m.pendingTagged)
    || m.voids + m.reversals + m.laterTagged > 0;
}

// ───────────────────────── month tag picker (submit form, review panel) ─────────────────────────
/** How many months back the submit form offers (the month of paid_on and the ones before it). */
export const TAG_MONTHS = 24;
/** Per month: net, what is already tagged (approved) and awaiting approval, and the room left = remaining − pending.
 *  A guide only: the tag is not binding; the overall cap (Available − Pending) is the only hard limit. */
export type TagRoom = { month: string; net: string; tagged: string; pendingTagged: string; room: string };
export async function loadTagRoom(sb: SupabaseClient, inst: string, from: string, to: string): Promise<TagRoom[]> {
  const st = await loadStatement(sb, inst, from, to);
  return st.months.map((m) => ({ month: m.month.slice(0, 7), net: m.net, tagged: m.tagged, pendingTagged: m.pendingTagged,
    room: subMoney(m.remaining, m.pendingTagged) }));
}
