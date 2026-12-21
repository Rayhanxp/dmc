import { NextResponse } from "next/server";
import { formatStudentNo } from "@/lib/student-no";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth";
import { exportScope } from "@/lib/export-scope";
import { duesExportArgs, readDuesParams, type RawDues } from "@/lib/dues-data";
import { dhakaToday } from "@/lib/period";

export const runtime = "nodejs";

// Student dues → CSV, with the same filters and order as /dues (class, status, month, sort). Same rules as the
// students export: built on the server, headers in the user's language, money as plain decimals, UTF-8 with BOM,
// formula-safe cells, and a last line saying so if the file was cut. Unlike the students export it is ONE database call
// (dues_export, ≤ 20,000 rows as one jsonb value): every dues_list page recomputes the institution's balances, so
// paging it cost ≈ 40 s for 6,000 rows; one call ≈ 0.5 s (docs/plans/performance-budget.md). Rows are written in chunks.
const MAX_ROWS = 20_000, CHUNK = 500;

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
  const p = readDuesParams(Object.fromEntries(url.searchParams));
  const t = await getTranslations("dues.export");
  const ts = await getTranslations("students.status");
  const { data: classes, error: ce } = await sb.from("classes").select("id, name").eq("institution_id", scope.inst).limit(500);
  if (ce) { console.error("dues export classes failed:", ce.message); return new NextResponse("Error", { status: 500 }); }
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
        const { data, error } = await sb.rpc("dues_export", duesExportArgs(p, scope.inst, MAX_ROWS));
        if (error) throw new Error(error.message);
        const res = (data ?? { rows: [], more: false }) as { rows: RawDues[]; more: boolean };
        for (let i = 0; i < res.rows.length; i += CHUNK) {
          const lines = res.rows.slice(i, i + CHUNK).map((r) => [formatStudentNo(r.student_no), r.student_code, r.full_name,
            r.class_id ? className.get(r.class_id) ?? "" : "", r.father_name, ...(phones ? [r.student_phone, r.guardian_phone] : []), ts(r.status), r.outstanding, r.due_items, r.oldest_due?.slice(0, 7) ?? "",
            r.last_paid_at ? dhakaDay(r.last_paid_at) : ""].map(cell).join(","));
          ctrl.enqueue(enc.encode(lines.join("\r\n") + "\r\n"));
        }
        if (res.more) ctrl.enqueue(enc.encode(`${cell(t("truncated", { max: MAX_ROWS }))}\r\n`));
        ctrl.close();
      } catch (e) {
        console.error("dues export failed:", e);
        ctrl.error(e);
      }
    },
  });
  const name = p.month ? `dues-${scope.tag}${p.month}-${dhakaToday()}.csv` : `dues-${scope.tag}${dhakaToday()}.csv`;
  return new NextResponse(stream, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" },
  });
}
