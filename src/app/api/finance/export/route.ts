import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth";
import { exportScope } from "@/lib/export-scope";
import { entriesArgs, readFinanceParams, toRow, type RawFinanceEntry } from "@/lib/finance-data";
import { dhakaToday } from "@/lib/period";

export const runtime = "nodejs";

// Income & expenses → CSV for one month, with the same filters and order as the list (type, category, paid by). Same
// rules as the other exports: built on the server, headers in the user's language, money as plain decimals, UTF-8 with
// BOM, formula-safe cells. Read through finance_entries (migration 027) in pages of 100 (its cap): a month of an
// institution is a few hundred rows at most; a last line says so if MAX_ROWS cut the file.
const MAX_ROWS = 5_000, PAGE = 100;

const cell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export async function GET(req: Request) {
  const me = await getSessionProfile();
  const url = new URL(req.url);
  const sb = await createClient();
  // The Institution Admin's own institution, or (Super Admin) the one named by ?inst=.
  const scope = await exportScope(me, url, sb);
  if (!scope) return new NextResponse("Forbidden", { status: 403 });
  const p = readFinanceParams(Object.fromEntries(url.searchParams));
  const t = await getTranslations("finance.export");
  const tk = await getTranslations("finance.kind");
  const tc = await getTranslations("finance.cat");
  const tl = await getTranslations("finance.list");
  const tm = await getTranslations("collect.method");
  const head = ["date", "type", "category", "note", "paidBy", "recordedBy", "method", "amount", "status", "voidedBy", "voidReason"] as const;

  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      ctrl.enqueue(enc.encode(`﻿${head.map((h) => cell(t(`col.${h}`))).join(",")}\r\n`));
      try {
        let offset = 0, total = 0;
        do {
          const { data, error } = await sb.rpc("finance_entries", entriesArgs(p, scope.inst, PAGE, offset));
          if (error) throw new Error(error.message);
          const rows = (data ?? []) as RawFinanceEntry[];
          total = Number(rows[0]?.total_count ?? 0);
          const lines = rows.map(toRow).map((r) => [
            r.date, tk(r.kind), r.categoryCode ? tc(`${r.kind}.${r.categoryCode}` as never) : r.categoryName, r.note,
            r.kind === "income" ? "" : r.paidBy === "headquarters" ? tl(me?.role === "super_admin" ? "byHqSa" : "byHq") : tl("byInst"), r.recorder,
            r.method ? tm(r.method) : "", r.kind === "income" ? r.amount : `-${r.amount}`,
            r.status === "voided" ? tl("voided") : t("confirmed"), r.voidedBy, r.voidReason,
          ].map(cell).join(","));
          if (lines.length) ctrl.enqueue(enc.encode(lines.join("\r\n") + "\r\n"));
          offset += rows.length;
          if (!rows.length) break;
        } while (offset < total && offset < MAX_ROWS);
        if (total > MAX_ROWS) ctrl.enqueue(enc.encode(`${cell(t("truncated", { max: MAX_ROWS }))}\r\n`));
        ctrl.close();
      } catch (e) {
        console.error("finance export failed:", e);
        ctrl.error(e);
      }
    },
  });
  const name = `income-expenses-${scope.tag}${p.month}-${dhakaToday()}.csv`;
  return new NextResponse(stream, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" },
  });
}
