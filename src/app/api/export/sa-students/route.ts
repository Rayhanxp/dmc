import { NextResponse } from "next/server";
import { getLocale, getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth";
import { csvStream, dhakaDay } from "@/lib/csv-stream";
import { readSaStudentParams } from "@/lib/sa-params";
import { dhakaToday } from "@/lib/period";
import { institutionName } from "@/i18n/format";
import type { Locale } from "@/i18n/config";

export const runtime = "nodejs";

// Students of every institution → CSV, with the page's filters (6b). Super Admin only. Read through sa_student_list
// (dues per row in SQL) 100 rows at a time and streamed. No guardian phone (decision 6b, same as the list).
const PAGE = 100, MAX_ROWS = 50_000;

export async function GET(req: Request) {
  const me = await getSessionProfile();
  if (!me) return new NextResponse("Unauthorized", { status: 401 });
  if (me.role !== "super_admin" || !me.passwordSetAt) return new NextResponse("Forbidden", { status: 403 });
  const p = readSaStudentParams(Object.fromEntries(new URL(req.url).searchParams));
  const sb = await createClient();
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations("saStudents.csv");
  const ts = await getTranslations("students.status");
  const head = ["institution", "code", "studentId", "name", "class", "section", "roll", "status", "due", "lastPayment"].map((k) => t(`col.${k}` as "col.code"));
  type R = { institution_name: string; institution_name_bn: string | null; institution_code: string; student_code: string; full_name: string;
    class_name: string | null; class_name_bn: string | null; section: string | null; roll: number | null; status: "active"; outstanding: string; last_paid_at: string | null };
  return csvStream(`students-all-${dhakaToday()}.csv`, head, async (offset) => {
    const { data, error } = await sb.rpc("sa_student_list", { p_inst: p.inst, p_class: p.classId, p_status: p.status === "all" ? null : p.status,
      p_q: p.q, p_dues_only: p.duesOnly, p_limit: PAGE, p_offset: offset });
    if (error) throw new Error(error.message);
    return ((data ?? []) as R[]).map((r) => [institutionName({ name: r.institution_name, name_bn: r.institution_name_bn }, locale), r.institution_code,
      r.student_code, r.full_name, (locale === "bn" && r.class_name_bn) || r.class_name, r.section, r.roll, ts(r.status), r.outstanding,
      r.last_paid_at ? dhakaDay(r.last_paid_at) : ""]);
  }, { page: PAGE, max: MAX_ROWS, truncated: t("truncated", { max: MAX_ROWS }) });
}
