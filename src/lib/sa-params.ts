import { z } from "zod";
import { dhakaToday } from "@/lib/period";

// URL state of the Super Admin's four 6b pages. Pure (no server imports) so it is unit-tested directly. Bad values fall
// back to the default instead of failing the page: the URL is user-editable.

const uuid = z.string().uuid().optional().catch(undefined);
const page = z.coerce.number().int().min(1).max(100000).catch(1);
const clean = (o: Record<string, string | undefined>) =>
  Object.fromEntries(Object.entries(o).filter((e): e is [string, string] => !!e[1]));

// ───────── Students (all institutions) ─────────
export const SA_STUDENT_PAGE = 50;
export type SaStudentStatus = "active" | "inactive" | "graduated" | "all";
export type SaStudentParams = { q: string | null; inst: string | null; classId: string | null; status: SaStudentStatus; duesOnly: boolean; page: number };
const studentSchema = z.object({
  q: z.string().trim().max(60).optional().catch(undefined),
  inst: uuid, class: uuid,
  status: z.enum(["active", "inactive", "graduated", "all"]).optional().catch(undefined),
  dues: z.literal("1").optional().catch(undefined),
  page,
});
export function readSaStudentParams(raw: Record<string, string | undefined>): SaStudentParams {
  const p = studentSchema.parse(raw);
  const inst = p.inst ?? null;
  // A class belongs to one institution: without one the class filter is ignored (the select is disabled too).
  return { q: p.q || null, inst, classId: inst ? p.class ?? null : null, status: p.status ?? "active", duesOnly: p.dues === "1", page: p.page };
}
export function saStudentQuery(p: SaStudentParams, over: Partial<Record<"q" | "inst" | "class" | "status" | "dues" | "page", string | undefined>> = {}) {
  return clean({ q: p.q ?? undefined, inst: p.inst ?? undefined, class: p.classId ?? undefined,
    status: p.status === "active" ? undefined : p.status, dues: p.duesOnly ? "1" : undefined, page: p.page > 1 ? String(p.page) : undefined, ...over });
}

// ───────── Income & expenses (all institutions) ─────────
export const SA_FINANCE_PAGE = 25;
/** Built-in category codes (seeded in every institution, 027). Custom categories are only offered once an institution is chosen. */
export const BUILTIN_CATEGORIES = {
  expense: ["salary", "rent", "utilities", "supplies", "maintenance", "transport", "events", "other"],
  income: ["donation", "rent_income", "other"],
} as const;
export type SaFinanceType = "all" | "expense" | "income";
export type SaFinanceParams = {
  inst: string | null; type: SaFinanceType; month: string; /** an institution's own category (uuid, only with inst) */ cat: string | null;
  /** a built-in category code, across every institution */ code: string | null;
  by: "institution" | "headquarters" | null; page: number;
};
const ALL_CODES = [...new Set<string>([...BUILTIN_CATEGORIES.expense, ...BUILTIN_CATEGORIES.income])] as [string, ...string[]];
const financeSchema = z.object({
  inst: uuid,
  type: z.enum(["all", "expense", "income"]).optional().catch(undefined),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional().catch(undefined),
  cat: z.string().optional().catch(undefined),
  by: z.enum(["institution", "headquarters"]).optional().catch(undefined),
  page,
});
export function readSaFinanceParams(raw: Record<string, string | undefined>, today = dhakaToday()): SaFinanceParams {
  const p = financeSchema.parse(raw);
  const now = today.slice(0, 7);
  const inst = p.inst ?? null;
  // ?cat= is either a built-in code (any institution) or, with an institution chosen, one of its own category ids.
  const isUuid = !!p.cat && z.string().uuid().safeParse(p.cat).success;
  const cat = inst && isUuid ? p.cat! : null;
  const code = !isUuid && p.cat && (ALL_CODES as string[]).includes(p.cat) ? p.cat : null;
  const type = p.type ?? "all";
  return { inst, type, month: p.month && p.month <= now ? p.month : now, cat, code,
    by: type === "income" ? null : p.by ?? null, page: p.page };
}
export function saFinanceQuery(p: SaFinanceParams, today = dhakaToday(), over: Partial<Record<"inst" | "type" | "month" | "cat" | "by" | "page", string | undefined>> = {}) {
  return clean({ inst: p.inst ?? undefined, type: p.type === "all" ? undefined : p.type, month: p.month === today.slice(0, 7) ? undefined : p.month,
    cat: p.cat ?? p.code ?? undefined, by: p.by ?? undefined, page: p.page > 1 ? String(p.page) : undefined, ...over });
}

// ───────── Admin management ─────────
export const ADMIN_PAGE = 50;
export type AdminTab = "all" | "institution" | "super" | "inactive";
export type AdminParams = { tab: AdminTab; q: string | null; page: number };
const adminSchema = z.object({
  tab: z.enum(["all", "institution", "super", "inactive"]).optional().catch(undefined),
  q: z.string().trim().max(60).optional().catch(undefined),
  page,
});
export function readAdminParams(raw: Record<string, string | undefined>): AdminParams {
  const p = adminSchema.parse(raw);
  return { tab: p.tab ?? "all", q: p.q || null, page: p.page };
}
export function adminQuery(p: AdminParams, over: Partial<Record<"tab" | "q" | "page", string | undefined>> = {}) {
  return clean({ tab: p.tab === "all" ? undefined : p.tab, q: p.q ?? undefined, page: p.page > 1 ? String(p.page) : undefined, ...over });
}

/** Last 24 months (newest first) for the month select. */
export function recentMonths(today = dhakaToday(), n = 24): string[] {
  let y = +today.slice(0, 4), m = +today.slice(5, 7);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    if (--m === 0) { m = 12; y--; }
  }
  return out;
}
