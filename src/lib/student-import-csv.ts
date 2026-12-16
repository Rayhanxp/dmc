// Pasted / uploaded CSV → rows for the existing-students import (5.3d, migration 028). Pure and client-safe.
// A header row is required: columns are found by name (English or Bengali, any order, case and spaces ignored), so a
// sheet with extra columns still works. Values are only tidied here (Bengali digits → Latin, dates and months to ISO,
// ৳ / commas dropped from amounts); SQL checks every rule and flags each row.
import { splitLine } from "./csv-rows.ts";

export type ImportRow = {
  name: string; class: string; section?: string; roll: string; phone?: string; admitted_on?: string; fee_start: string;
  monthly_fee?: string; previous_balance?: string; code?: string;
};
export type ImportField = keyof ImportRow;

/** Template header (English, fixed order). */
export const TEMPLATE_COLUMNS = ["name", "class", "section", "roll", "guardian_phone", "admission_date", "fee_start_month",
  "monthly_fee", "previous_balance", "student_code"] as const;
export const REQUIRED: ImportField[] = ["name", "class", "roll", "fee_start"];
export const MAX_ROWS = 500;

// Header names accepted for each column. The Bengali ones are written as \u escapes: they are matching keys for the
// admin's own sheet, never shown in the UI (labels come from t(): students.import.field / col), and the i18n check
// rightly refuses Bengali literals in source.
const ALIASES: Record<ImportField, string[]> = {
  name: ["name", "student name", "full name", "\u09A8\u09BE\u09AE", "\u09B6\u09BF\u0995\u09CD\u09B7\u09BE\u09B0\u09CD\u09A5\u09C0\u09B0 \u09A8\u09BE\u09AE"],
  class: ["class", "\u09B6\u09CD\u09B0\u09C7\u09A3\u09BF", "\u09B6\u09CD\u09B0\u09C7\u09A3\u09C0", "\u0995\u09CD\u09B2\u09BE\u09B8"],
  section: ["section", "\u09B6\u09BE\u0996\u09BE", "\u09B8\u09C7\u0995\u09B6\u09A8"],
  roll: ["roll", "roll no", "\u09B0\u09CB\u09B2", "\u09B0\u09CB\u09B2 \u09A8\u0982"],
  phone: ["guardian phone", "guardian_phone", "phone", "mobile", "\u0985\u09AD\u09BF\u09AD\u09BE\u09AC\u0995\u09C7\u09B0 \u09AB\u09CB\u09A8", "\u09AB\u09CB\u09A8", "\u09AE\u09CB\u09AC\u09BE\u0987\u09B2"],
  admitted_on: ["admission date", "admission_date", "admitted on", "\u09AD\u09B0\u09CD\u09A4\u09BF\u09B0 \u09A4\u09BE\u09B0\u09BF\u0996"],
  fee_start: ["fee start month", "fee_start_month", "fees from", "fee start", "\u09AB\u09BF \u09B6\u09C1\u09B0\u09C1\u09B0 \u09AE\u09BE\u09B8", "\u09AB\u09BF \u09B6\u09C1\u09B0\u09C1"],
  monthly_fee: ["monthly fee", "monthly_fee", "\u09AE\u09BE\u09B8\u09BF\u0995 \u09AB\u09BF", "\u09AE\u09BE\u09B8\u09BF\u0995 \u09AC\u09C7\u09A4\u09A8"],
  previous_balance: ["previous balance", "previous_balance", "opening balance", "\u0986\u0997\u09C7\u09B0 \u09AC\u0995\u09C7\u09AF\u09BC\u09BE", "\u09AA\u09C2\u09B0\u09CD\u09AC\u09C7\u09B0 \u09AC\u0995\u09C7\u09AF\u09BC\u09BE"],
  code: ["student code", "student_code", "student id", "code", "\u09B6\u09BF\u0995\u09CD\u09B7\u09BE\u09B0\u09CD\u09A5\u09C0 \u0995\u09CB\u09A1", "\u0986\u0987\u09A1\u09BF"],
};
const key = (s: string) => s.toLowerCase().replace(/[_\s]+/g, " ").trim();
const LOOKUP = new Map<string, ImportField>(Object.entries(ALIASES).flatMap(([f, names]) => names.map((n) => [key(n), f as ImportField])));

/** Bengali digits U+09E6–U+09EF → 0–9. */
export const latinDigits = (s: string) => s.replace(/[\u09E6-\u09EF]/g, (d) => String(d.charCodeAt(0) - 0x09E6));
const pad = (n: string | number) => String(n).padStart(2, "0");
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** 2025-01-10 · 10/01/2025 · 10-1-2025 · 10.01.2025 (day first, as written in Bangladesh) → YYYY-MM-DD. */
export function isoDate(v: string): string {
  const s = latinDigits(v).trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  return s;
}

/** 2026-03 · 03/2026 · 3-2026 · Mar 2026 · March-2026 · any full date → YYYY-MM. */
export function isoMonth(v: string): string {
  const s = latinDigits(v).trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})$/);
  if (m) return `${m[1]}-${pad(m[2])}`;
  m = s.match(/^(\d{1,2})[-/.](\d{4})$/);
  if (m) return `${m[2]}-${pad(m[1])}`;
  m = s.match(/^([A-Za-z]{3,9})[\s\-/.,]+(\d{4})$/);
  if (m) { const i = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()); if (i >= 0) return `${m[2]}-${pad(i + 1)}`; }
  const d = isoDate(s);
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d.slice(0, 7);
  return s;
}

const amount = (s: string) => latinDigits(s).replace(/[৳,\s]/g, "").replace(/^Tk\.?/i, "");
const phone = (s: string) => latinDigits(s).replace(/[\s\-()]/g, "");

export type ParsedImport = { rows: ImportRow[]; missing: ImportField[]; unknown: string[]; empty: boolean };

export function parseImportCsv(text: string): ParsedImport {
  const lines = text.replace(/^﻿/, "").split(/\r\n|\n|\r/).filter((l) => l.replace(/[,;\t\s]/g, "") !== "");
  if (lines.length === 0) return { rows: [], missing: [], unknown: [], empty: true };
  const first = lines[0];
  const sep = first.includes("\t") ? "\t" : first.split(";").length > first.split(",").length ? ";" : ",";
  const head = splitLine(first, sep).map((h) => LOOKUP.get(key(h)));
  const unknown = splitLine(first, sep).filter((h, i) => h && !head[i]);
  const missing = REQUIRED.filter((f) => !head.includes(f));
  if (missing.length) return { rows: [], missing, unknown, empty: false };
  const rows = lines.slice(1).map((l) => {
    const cells = splitLine(l, sep);
    const r: Partial<Record<ImportField, string>> = {};
    head.forEach((f, i) => { if (f && cells[i] !== undefined && cells[i] !== "" && r[f] === undefined) r[f] = cells[i]; });
    const out: ImportRow = { name: r.name ?? "", class: r.class ?? "", roll: latinDigits(r.roll ?? ""), fee_start: r.fee_start ? isoMonth(r.fee_start) : "" };
    if (r.section) out.section = r.section;
    if (r.phone) out.phone = phone(r.phone);
    if (r.admitted_on) out.admitted_on = isoDate(r.admitted_on);
    if (r.monthly_fee) out.monthly_fee = amount(r.monthly_fee);
    if (r.previous_balance) { const b = amount(r.previous_balance); if (!/^0+(\.0+)?$/.test(b)) out.previous_balance = b; }
    if (r.code) out.code = r.code;
    return out;
  });
  return { rows, missing, unknown, empty: false };
}

/** The template file: the header only (no sample rows, so nothing fake can be imported by mistake). */
export const templateCsv = () => `﻿${TEMPLATE_COLUMNS.join(",")}\r\n`;
