import "server-only";
import ExcelJS from "exceljs";
import type { ReportResult } from "@/lib/reports";
import { sumMoney } from "@/lib/money";

/** Exact "1234.50" for a money cell (BigInt paisa; never Number() arithmetic). */
const moneyText = (v: unknown) => sumMoney([v as string | number | null | undefined]);

// Spreadsheet apps run text starting with = + - @ as a formula. Neutralise it in text cells.
const safe = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

export function toCsv(r: ReportResult): string {
  const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const lines = [r.columns.map((c) => q(c.label)).join(",")];
  for (const row of r.rows) {
    lines.push(r.columns.map((c) => {
      const v = row[c.key];
      if (v === null || v === undefined) return "";
      return c.type === "money" ? moneyText(v) : q(safe(String(v)));
    }).join(","));
  }
  if (r.note) lines.push("", q(safe(r.note))); // the report's basis / caveat travels with the file
  return "﻿" + lines.join("\r\n"); // BOM so Excel reads Bengali correctly
}

export async function toXlsx(r: ReportResult): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(r.title.slice(0, 30));
  ws.columns = r.columns.map((c) => ({ header: c.label, key: c.key, width: Math.max(14, c.label.length + 4), style: c.type === "money" ? { numFmt: "#,##0.00" } : {} }));
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  for (const row of r.rows) {
    const out: Record<string, string | number | null> = {};
    for (const c of r.columns) { const v = row[c.key]; // Excel stores numbers as doubles, so one conversion of the exact 2-decimal string happens here, with no arithmetic.
      out[c.key] = c.type === "money" ? Number(moneyText(v)) : v === null || v === undefined ? "" : safe(String(v)); }
    ws.addRow(out);
  }
  if (r.note) { ws.addRow({}); ws.addRow([safe(r.note)]).font = { italic: true }; } // the report's basis / caveat travels with the file
  return Buffer.from(await wb.xlsx.writeBuffer());
}
