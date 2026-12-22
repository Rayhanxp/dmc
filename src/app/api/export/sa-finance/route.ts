import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth";
import { csvStream } from "@/lib/csv-stream";
import { saFinanceArgs, toSaFinanceRow, type RawSaFinanceEntry } from "@/lib/sa-data";
import { readSaFinanceParams } from "@/lib/sa-params";

export const runtime = "nodejs";

// Income & expenses of every institution → CSV for one month, with the page's filters and order (6b). Super Admin only.
// Read through sa_finance_entries 100 rows at a time (its cap) and streamed; a last line says so if MAX_ROWS cut it.
const PAGE = 100, MAX_ROWS = 20_000;

export async function GET(req: Request) {
  const me = await getSessionProfile();
  if (!me) return new NextResponse("Unauthorized", { status: 401 });
  if (me.role !== "super_admin" || !me.passwordSetAt) return new NextResponse("Forbidden", { status: 403 });
  const p = readSaFinanceParams(Object.fromEntries(new URL(req.url).searchParams));
  const sb = await createClient();
  const t = await getTranslations("saFinance.csv");
  const tk = await getTranslations("finance.kind");
  const tc = await getTranslations("finance.cat");
  const tl = await getTranslations("finance.list");
  const head = ["date", "institution", "type", "category", "note", "paidBy", "recordedBy", "amount", "status"].map((k) => t(`col.${k}` as "col.date"));
  return csvStream(`income-expenses-all-${p.month}.csv`, head, async (offset) => {
    const { data, error } = await sb.rpc("sa_finance_entries", { ...saFinanceArgs(p), p_type: p.type, p_limit: PAGE, p_offset: offset });
    if (error) throw new Error(error.message);
    return ((data ?? []) as RawSaFinanceEntry[]).map(toSaFinanceRow).map((r) => [r.date, r.institutionCode, tk(r.kind),
      r.categoryCode ? tc(`${r.kind}.${r.categoryCode}` as never) : r.categoryName ?? "", r.note,
      r.kind === "income" ? "" : r.paidBy === "headquarters" ? tl("byHqSa") : tl("byInst"), r.recorder,
      r.kind === "expense" ? `-${r.amount}` : r.amount, r.status === "voided" ? tl("voided") : t("confirmed")]);
  }, { page: PAGE, max: MAX_ROWS, truncated: t("truncated", { max: MAX_ROWS }) });
}
