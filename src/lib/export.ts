import "server-only";
import ExcelJS from "exceljs";
import type { ReportResult } from "@/lib/reports";

// Spreadsheet apps run text starting with = + - @ as a formula. Neutralise it in text cells.
const safe = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

export function toCsv(r: ReportResult): string {
  const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const lines = [r.columns.map((c) => q(c.label)).join(",")];
  for (const row of r.rows) {
    lines.push(r.columns.map((c) => {
      const v = row[c.key];
      if (v === null || v === undefined) return "";
      return c.type === "money" ? Number(v).toFixed(2) : q(safe(String(v)));
    }).join(","));
  }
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
    for (const c of r.columns) { const v = row[c.key]; out[c.key] = c.type === "money" ? Math.round(Number(v ?? 0) * 100) / 100 : v === null || v === undefined ? "" : safe(String(v)); }
    ws.addRow(out);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
