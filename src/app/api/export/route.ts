import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth";
import { paramsSchema, runReport } from "@/lib/reports";
import { toCsv, toXlsx } from "@/lib/export";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const me = await getSessionProfile();
  if (!me) return new NextResponse("Unauthorized", { status: 401 });
  const parsed = paramsSchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return new NextResponse("Bad request", { status: 400 });
  const p = parsed.data;
  if (p.report === "institutions" && me.role !== "super_admin") return new NextResponse("Forbidden", { status: 403 });

  const sb = await createClient(); // RLS limits every query to what this user may read
  let result;
  try { result = await runReport(sb, p, me.role === "super_admin"); }
  catch { return new NextResponse("Report failed", { status: 500 }); }

  const name = `kosh-${p.report}-${result.range.from}_${result.range.to}`;
  const common = { "Cache-Control": "private, no-store" };
  if (p.format === "xlsx") {
    return new NextResponse(new Uint8Array(await toXlsx(result)), { headers: { ...common, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}.xlsx"` } });
  }
  return new NextResponse(toCsv(result), { headers: { ...common, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"` } });
}
