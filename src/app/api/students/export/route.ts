import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth";
import { exportScope } from "@/lib/export-scope";
import { readListParams } from "@/lib/students-data";
import { dhakaToday } from "@/lib/period";
import { formatStudentNo } from "@/lib/student-no";

export const runtime = "nodejs";

// Students list → CSV, with the same filters as the page (?q, class, status, dues). Server side and paged:
// student_list (SQL dues per row) is read 100 rows at a time and streamed out, so nothing unbounded is ever held in
// memory or sent in one query (rule 12). Column headers in the user's language; money as plain decimals ("1500.00")
// so spreadsheets can add them. UTF-8 with BOM so Excel shows Bengali names.
const PAGE = 100, MAX_ROWS = 20_000;
type LR = { student_no: string; student_code: string | null; full_name: string; class_id: string | null; father_name: string | null;
  student_phone: string | null; guardian_phone: string | null; status: string; outstanding: string; due_items: number; oldest_due: string | null; last_paid_at: string | null; total: number };

/** One CSV cell: quoted, and a leading = + - @ neutralised so a name can never run as a spreadsheet formula. */
const cell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};
const dhakaDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date(iso));

export async function GET(req: Request) {
  const me = await getSessionProfile();
  const url = new URL(req.url);
  const sb = await createClient();
  // The Institution Admin's own institution, or (Super Admin, read only) the one named by ?inst=.
  const scope = await exportScope(me, url, sb);
  if (!scope) return new NextResponse("Forbidden", { status: 403 });
  const p = readListParams(Object.fromEntries(url.searchParams));
  const t = await getTranslations("students.export");
  const ts = await getTranslations("students.status");
  const { data: classes, error: ce } = await sb.from("classes").select("id, name").eq("institution_id", scope.inst).limit(500);
  if (ce) { console.error("export classes failed:", ce.message); return new NextResponse("Error", { status: 500 }); }
  const className = new Map((classes ?? []).map((c) => [c.id as string, c.name as string]));
  // 6e: no section / roll. Phones only for the Institution Admin: the Super Admin's file never carries a phone number.
  const phones = me?.role === "institution_admin";
  const head = ["code", "oldNo", "name", "class", "father", ...(phones ? ["studentPhone", "phone"] as const : []), "status",
    "due", "dueItems", "oldestDue", "lastPayment"] as const;

  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      ctrl.enqueue(enc.encode(`﻿${head.map((h) => cell(t(`col.${h}`))).join(",")}\r\n`));
      try {
        for (let offset = 0; offset < MAX_ROWS; offset += PAGE) {
          const { data, error } = await sb.rpc("student_list", {
            p_class: p.classId, p_status: p.status === "all" ? null : p.status, p_q: p.q,
            p_limit: PAGE, p_offset: offset, p_inst: scope.inst, p_dues_only: p.duesOnly,
          });
          if (error) throw new Error(error.message);
          const rows = (data ?? []) as LR[];
          const lines = rows.map((r) => [formatStudentNo(r.student_no), r.student_code, r.full_name, r.class_id ? className.get(r.class_id) ?? "" : "",
            r.father_name, ...(phones ? [r.student_phone, r.guardian_phone] : []), ts(r.status as "active"), r.outstanding, r.due_items, r.oldest_due?.slice(0, 7) ?? "",
            r.last_paid_at ? dhakaDay(r.last_paid_at) : ""].map(cell).join(","));
          if (lines.length) ctrl.enqueue(enc.encode(lines.join("\r\n") + "\r\n"));
          if (rows.length < PAGE) break;
          // Never cut the file silently: say so on the last line.
          if (offset + PAGE >= MAX_ROWS) ctrl.enqueue(enc.encode(`${cell(t("truncated", { max: MAX_ROWS }))}\r\n`));
        }
        ctrl.close();
      } catch (e) {
        console.error("students export failed:", e);
        ctrl.error(e);
      }
    },
  });
  return new NextResponse(stream, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="students-${scope.tag}${dhakaToday()}.csv"`,
      "Cache-Control": "private, no-store" },
  });
}
