import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sumMoney } from "@/lib/money";
import { nextMonth } from "@/lib/report-math";

// Read-only loaders for the Super Admin screens. Every query runs with the caller's session (RLS applies).
// Money stays an exact NUMERIC string end to end; a failed query throws (the page shows the error, never zeros).

/** One NUMERIC value → canonical "1234.50" (null → "0.00"; garbage throws). */
const money = (v: unknown) => sumMoney([v as string | number | null | undefined]);
const count = (v: unknown) => Number(v ?? 0); // head-counts are integers, never money

export type InstitutionRow = {
  id: string; name: string; name_bn: string | null; code: string; address: string | null; status: "active" | "inactive";
  createdAt: string;
  studentsTotal: number; studentsActive: number; owing: number; newStudents: number; paymentsCount: number;
  /** All-time, as of today. */
  outstanding: string; billedTotal: string;
  /** Within the period. */
  collections: string; otherIncome: string; expenses: string; approved: string;
  /** Pending right now (not a period figure). */
  pending: string; pendingCount: number;
};

function must<T>(r: { data: T | null; error: { message: string } | null }, what: string): T {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return (r.data ?? []) as T;
}

/** Every institution with period figures for [from, to] and all-time dues. Sorted by name. */
export async function loadInstitutionRows(sb: SupabaseClient, from: string, to: string): Promise<InstitutionRow[]> {
  const [inst, stats, totals, pend] = await Promise.all([
    sb.from("institutions").select("id, name, name_bn, code, address, status, created_at").order("name"),
    sb.from("v_institution_stats").select("institution_id, students_total, students_active, outstanding_dues, students_owing, billed_total"),
    sb.rpc("institution_period_totals", { p_from: from, p_to: to }),
    sb.from("remittance_submissions").select("institution_id, amount").eq("status", "pending"),
  ]);
  const st = new Map(must<Record<string, unknown>[]>(stats, "v_institution_stats").map((r) => [r.institution_id as string, r]));
  const tt = new Map(must<Record<string, unknown>[]>(totals, "institution_period_totals").map((r) => [r.institution_id as string, r]));
  const pendBy = new Map<string, unknown[]>();
  for (const r of must<{ institution_id: string; amount: unknown }[]>(pend, "remittance_submissions")) {
    pendBy.set(r.institution_id, [...(pendBy.get(r.institution_id) ?? []), r.amount]);
  }
  return must<Record<string, unknown>[]>(inst, "institutions").map((i) => {
    const id = i.id as string, s = st.get(id) ?? {}, t = tt.get(id) ?? {}, p = pendBy.get(id) ?? [];
    return {
      id, name: i.name as string, name_bn: (i.name_bn as string | null) ?? null, code: i.code as string,
      address: (i.address as string | null) ?? null, status: i.status as "active" | "inactive", createdAt: i.created_at as string,
      studentsTotal: count(s.students_total), studentsActive: count(s.students_active), owing: count(s.students_owing),
      newStudents: count(t.new_students), paymentsCount: count(t.payments_count),
      outstanding: money(s.outstanding_dues), billedTotal: money(s.billed_total),
      collections: money(t.collections), otherIncome: money(t.other_income), expenses: money(t.expenses), approved: money(t.approved_remittance),
      pending: sumMoney(p as (string | null)[]), pendingCount: p.length,
    };
  });
}

/** Total collections of all institutions for [from, to] (for the "vs last year" comparison). */
export async function loadCollectionsTotal(sb: SupabaseClient, from: string, to: string): Promise<string> {
  const r = await sb.rpc("institution_period_totals", { p_from: from, p_to: to });
  return sumMoney(must<{ collections: string }[]>(r, "institution_period_totals").map((x) => x.collections));
}

export type PendingSummary = { count: number; total: string; oldest: string | null; institutionIds: string[] };

/** Submissions waiting for review right now, oldest first. */
export async function loadPending(sb: SupabaseClient): Promise<PendingSummary> {
  const rows = must<{ institution_id: string; amount: string; submitted_at: string }[]>(
    await sb.from("remittance_submissions").select("institution_id, amount, submitted_at").eq("status", "pending").order("submitted_at"),
    "remittance_submissions");
  return {
    count: rows.length, total: sumMoney(rows.map((r) => r.amount)), oldest: rows[0]?.submitted_at ?? null,
    institutionIds: [...new Set(rows.map((r) => r.institution_id))],
  };
}

export type MonthPoint = { month: string; collections: string; expenses: string; approved: string };

/** Jan..Dec of `year`: student collections, expenses and approved remittance per month (all institutions, or one). */
export async function loadYearMonths(sb: SupabaseClient, year: number, institutionId?: string): Promise<MonthPoint[]> {
  const from = `${year}-01-01`, to = `${year}-12-01`;
  let a = sb.from("v_monthly_summary").select("month, collections, expenses").gte("month", from).lte("month", to);
  let b = sb.from("v_monthly_remittance").select("month, approved").gte("month", from).lte("month", to);
  if (institutionId) { a = a.eq("institution_id", institutionId); b = b.eq("institution_id", institutionId); }
  const [sum, rem] = await Promise.all([a, b]);
  const months = new Map<string, { c: unknown[]; e: unknown[]; a: unknown[] }>();
  for (let m = `${year}-01`; m <= `${year}-12`; m = nextMonth(m)) months.set(m, { c: [], e: [], a: [] });
  for (const r of must<{ month: string; collections: unknown; expenses: unknown }[]>(sum, "v_monthly_summary")) {
    const e = months.get(r.month.slice(0, 7)); if (e) { e.c.push(r.collections); e.e.push(r.expenses); }
  }
  for (const r of must<{ month: string; approved: unknown }[]>(rem, "v_monthly_remittance")) {
    months.get(r.month.slice(0, 7))?.a.push(r.approved);
  }
  return [...months].map(([month, v]) => ({
    month, collections: sumMoney(v.c as string[]), expenses: sumMoney(v.e as string[]), approved: sumMoney(v.a as string[]),
  }));
}

/** Names of each institution's active admins, by institution id (for lists and search). */
export async function loadAdminNames(sb: SupabaseClient): Promise<Record<string, string[]>> {
  const rows = must<{ institution_id: string; profiles: { full_name: string; is_active: boolean } | null }[]>(
    await sb.from("institution_admins").select("institution_id, profiles(full_name, is_active)"), "institution_admins");
  const out: Record<string, string[]> = {};
  for (const r of rows) {
    if (!r.profiles?.is_active) continue;
    (out[r.institution_id] ??= []).push(r.profiles.full_name);
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => a.localeCompare(b));
  return out;
}

export type InstitutionProfile = {
  id: string; name: string; name_bn: string | null; code: string; address: string | null; phone: string | null;
  eiin: string | null; board_college_code: string | null; established_year: number | null;
  status: "active" | "inactive"; status_reason: string | null; created_at: string;
};

/** One institution's profile, or null when it does not exist (or RLS hides it). */
export async function loadInstitutionProfile(sb: SupabaseClient, id: string): Promise<InstitutionProfile | null> {
  const r = await sb.from("institutions")
    .select("id, name, name_bn, code, address, phone, eiin, board_college_code, established_year, status, status_reason, created_at")
    .eq("id", id).maybeSingle();
  if (r.error) throw new Error(`institutions: ${r.error.message}`);
  return (r.data as InstitutionProfile | null) ?? null;
}

/** Money held at the institution right now, all time: collections + other income − expenses − approved remittance. */
export async function loadAvailable(sb: SupabaseClient, id: string): Promise<string> {
  const r = await sb.from("v_institution_financials").select("available").eq("institution_id", id).maybeSingle();
  if (r.error) throw new Error(`v_institution_financials: ${r.error.message}`);
  return money(r.data?.available);
}
