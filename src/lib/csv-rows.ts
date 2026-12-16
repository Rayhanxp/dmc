// Pasted / uploaded CSV → rows of {code, amount, note} for the bulk "Previous balance" (5.3b). Pure and client-safe
// (no dependency). Accepts comma, semicolon or tab separators, "quoted" cells with "" escapes, CRLF, a UTF-8 BOM and
// an optional header row (see below). Nothing is decided here: SQL checks every row.

export type CsvRow = { code: string; amount: string; note?: string };

export function splitLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"' && cur.trim() === "") { q = true; cur = ""; }
    else if (c === sep) { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** Amount cells may carry thousands separators or a ৳ sign; those are dropped, anything else is kept for SQL to judge. */
const amountText = (s: string) => s.replace(/[৳,\s]/g, "").replace(/^Tk\.?/i, "");

export function parseOpeningCsv(text: string): { rows: CsvRow[]; header: boolean } {
  const lines = text.replace(/^﻿/, "").split(/\r\n|\n|\r/).filter((l) => l.trim() !== "");
  if (lines.length === 0) return { rows: [], header: false };
  const first = lines[0];
  const sep = first.includes("\t") ? "\t" : first.split(";").length > first.split(",").length ? ";" : ",";
  const cells = lines.map((l) => splitLine(l, sep));
  // A header row: its amount cell is not a number and its first cell has no digit (student IDs have digits; column
  // names in any language do not), so a bad first data row is never dropped silently: SQL flags it instead.
  const header = !/^\d+(\.\d+)?$/.test(amountText(cells[0][1] ?? "")) && !/\d/.test(cells[0][0] ?? "");
  const rows = (header ? cells.slice(1) : cells).map(([code = "", amount = "", ...rest]) => {
    const note = rest.join(sep === "\t" ? " " : `${sep} `).trim();
    return { code, amount: amountText(amount), ...(note ? { note } : {}) };
  });
  return { rows, header };
}
