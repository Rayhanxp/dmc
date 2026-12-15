import { NextResponse } from "next/server";
import { getLocale } from "next-intl/server";
import type { Locale } from "@/i18n/config";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth";
import { buildExport, readParams } from "@/lib/reports";
import { toCsv, toXlsx } from "@/lib/export";

export const runtime = "nodejs";

/** Reports → CSV / XLSX. Same params as the screen; RLS limits every query to what this user may read. */
export async function GET(req: Request) {
  const me = await getSessionProfile();
  if (!me) return new NextResponse("Unauthorized", { status: 401 });
  const isSuper = me.role === "super_admin";
  const raw = Object.fromEntries(new URL(req.url).searchParams);
  if (raw.report === "institutions" && !isSuper) return new NextResponse("Forbidden", { status: 403 });
  const p = readParams(raw, isSuper);

  const sb = await createClient();
  let result;
  try { result = await buildExport(sb, p, isSuper, (await getLocale()) as Locale); }
  catch (e) { console.error("export failed:", p.report, e instanceof Error ? e.message : e); return new NextResponse("Report failed", { status: 500 }); }

  const name = p.report === "dues" || p.report === "institutions" ? `kosh-${p.report}` : `kosh-${p.report}-${p.from}_${p.to}`;
  const common = { "Cache-Control": "private, no-store" };
  if (p.format === "xlsx") {
    return new NextResponse(new Uint8Array(await toXlsx(result)), { headers: { ...common, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}.xlsx"` } });
  }
  return new NextResponse(toCsv(result), { headers: { ...common, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"` } });
}
