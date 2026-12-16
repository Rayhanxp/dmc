import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth";
import { duesArgs, readDuesParams, type RawDues } from "@/lib/dues-data";
import { dhakaToday } from "@/lib/period";

export const runtime = "nodejs";

// Student dues → CSV, with the same filters and order as /dues (class, section, status, month, sort). Same rules as the
// students export: server side and paged (dues_list, 100 rows at a time, streamed), headers in the user's language,
// money as plain decimals, UTF-8 with BOM, formula-safe cells, and a last line saying so if the file was cut.
const PAGE = 100, MAX_ROWS = 20_000;

const cell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};
const dhakaDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date(iso));

export async function GET(req: Request) {
  const me = await getSessionProfile();
  if (!me || me.role !== "institution_admin" || !me.institutionId || !me.passwordSetAt) return new NextResponse("Forbidden", { status: 403 });
  const p = readDuesParams(Object.fromEntries(new URL(req.url).searchParams));
  const t = await getTranslations("dues.export");
  const ts = await getTranslations("students.status");
  const sb = await createClient();
  const { data: classes, error: ce } = await sb.from("classes").select("id, name").limit(500);
  if (ce) { console.error("dues export classes failed:", ce.message); return new NextResponse("Error", { status: 500 }); }
  const className = new Map((classes ?? []).map((c) => [c.id as string, c.name as string]));
  const head = ["code", "name", "class", "section", "roll", "status", "guardian", "phone", "due", "dueItems", "oldestDue", "lastPayment"] as const;

  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      ctrl.enqueue(enc.encode(`﻿${head.map((h) => cell(t(`col.${h}`))).join(",")}\r\n`));
      try {
        for (let offset = 0; offset < MAX_ROWS; offset += PAGE) {
          const { data, error } = await sb.rpc("dues_list", duesArgs(p, me.institutionId!, PAGE, offset));
          if (error) throw new Error(error.message);
          const rows = (data ?? []) as RawDues[];
          const lines = rows.map((r) => [r.student_code, r.full_name, r.class_id ? className.get(r.class_id) ?? "" : "", r.section, r.roll,
            ts(r.status), r.guardian_name, r.guardian_phone, r.outstanding, r.due_items, r.oldest_due?.slice(0, 7) ?? "",
            r.last_paid_at ? dhakaDay(r.last_paid_at) : ""].map(cell).join(","));
          if (lines.length) ctrl.enqueue(enc.encode(lines.join("\r\n") + "\r\n"));
          if (rows.length < PAGE) break;
          if (offset + PAGE >= MAX_ROWS) ctrl.enqueue(enc.encode(`${cell(t("truncated", { max: MAX_ROWS }))}\r\n`));
        }
        ctrl.close();
      } catch (e) {
        console.error("dues export failed:", e);
        ctrl.error(e);
      }
    },
  });
  const name = p.month ? `dues-${p.month}-${dhakaToday()}.csv` : `dues-${dhakaToday()}.csv`;
  return new NextResponse(stream, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" },
  });
}
