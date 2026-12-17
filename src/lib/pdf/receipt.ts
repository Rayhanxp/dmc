import "server-only";
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import { PdfText } from "./text.ts";
import { formatBDTFixed, sumMoney } from "../money.ts";
import { amountInWords } from "../amount-words.ts";

// Fee receipt = voucher Variant B (developer decision, docs/plans/phase-5-institution.md §4ক): one A4 page with a
// STUDENT COPY on top and an OFFICE COPY below, a dashed cut line between them.
// Labels are English only (rule 11). User-entered text — student name, class, note, reference, void reason — is printed
// as entered, Bengali included, shaped by HarfBuzz (./text.ts). The institution's English name only (no Bengali name).

export type ReceiptLine = { label: string; period: string; amount: string; part: boolean };
export type ReceiptData = {
  institution: { name: string; address?: string | null; phone?: string | null; eiin?: string | null };
  receiptNo: string; dateText: string;
  student: { name: string; code: string; className: string | null; section: string | null; roll: string | null;
    /** English status label, only when the student was not active at payment time (5.3b) */ status?: string | null };
  lines: ReceiptLine[];
  total: string; method: string; reference: string | null;
  /** Dues before / after this payment, as they were when it was paid. null = not recorded (payments before 023). */
  previousDues: string | null; currentDues: string | null;
  note: string | null; receivedBy: string | null; printedAt: string;
  voided: boolean; voidReason: string | null;
  /** The institution's small logo (128 px PNG made in the browser, migration 030), or null. Never a student photo. */
  logo?: Uint8Array | null;
};

/** Labels on the PDF (English, rule 11) — one place, so the receipt page can show the same words. */
export const RECEIPT_METHOD: Record<string, string> = { cash: "Cash", bkash: "bKash", nagad: "Nagad", bank: "Bank", other: "Other" };

const INK = rgb(0.06, 0.09, 0.16), MUTE = rgb(0.38, 0.43, 0.51), RULE = rgb(0.82, 0.85, 0.9);
const BAND = rgb(0.93, 0.94, 0.98), ACCENT = rgb(0.26, 0.22, 0.79), RED = rgb(0.72, 0.1, 0.1);
const ROW_H = 17; // one fee line; a copy is half a page, so the rows that fit are counted from the space left

/** "Jun 2026" … "Dec 2026" → "Jun–Dec 2026" (same year), else "Dec 2025–Feb 2026": fits the Period column. */
function span(a: string, b: string): string {
  if (a === b) return a;
  const [am, ay] = a.split(" "), [bm, by] = b.split(" ");
  return ay && ay === by ? `${am}–${bm} ${ay}` : `${a}–${b}`;
}

type Box = { x: number; y: number; w: number; h: number }; // y = bottom edge (PDF coordinates)

function copy(page: PDFPage, t: PdfText, wm: PDFFont, d: ReceiptData, b: Box, copyLabel: string, logo: PDFImage | null) {
  const m = 24, L = b.x + m, R = b.x + b.w - m;
  const tw = (s: string, size: number, bold = false) => t.width(s, size, bold);
  const txt = (s: string, x: number, y: number, size = 9, o: { bold?: boolean; color?: RGB; right?: boolean } = {}) =>
    t.draw(page, s, x, y, { size, bold: o.bold, color: o.color ?? INK, align: o.right ? "right" : "left" });
  const hr = (x1: number, x2: number, y: number, th = 0.6, color = RULE) => page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: th, color });
  const fit = (s: string, size: number, max: number, bold = false) => { // ellipsis instead of running off the box
    if (tw(s, size, bold) <= max) return s;
    let lo = 0, hi = s.length;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (tw(s.slice(0, mid) + "…", size, bold) <= max) lo = mid; else hi = mid - 1; }
    return s.slice(0, lo).trimEnd() + "…";
  };

  // ── Header: institution (logo, when there is one, left of the name: 30 pt square)
  let y = b.y + b.h - m - 12;
  const top = y;
  const LOGO = 30, HL = logo ? L + LOGO + 8 : L;
  if (logo) page.drawImage(logo, { x: L, y: top + 11 - LOGO, width: LOGO, height: LOGO });
  const cw = tw(copyLabel, 7.5, true) + 12;
  txt(fit(d.institution.name, 14, R - HL - cw - 8, true), HL, y, 14, { bold: true });
  page.drawRectangle({ x: R - cw, y: y - 3, width: cw, height: 13, borderColor: ACCENT, borderWidth: 0.8 });
  txt(copyLabel, R - 6, y + 0.5, 7.5, { bold: true, color: ACCENT, right: true });
  y -= 12;
  if (d.institution.address) { txt(fit(d.institution.address, 8, R - HL), HL, y, 8, { color: MUTE }); y -= 10; }
  const contact = [d.institution.phone && `Phone: ${d.institution.phone}`, d.institution.eiin && `EIIN: ${d.institution.eiin}`].filter(Boolean).join("   ·   ");
  if (contact) { txt(contact, HL, y, 8, { color: MUTE }); y -= 10; }
  if (logo) y = Math.min(y, top + 11 - LOGO - 6);
  y -= 4;

  // ── Title band + receipt no / date
  page.drawRectangle({ x: L, y: y - 16, width: R - L, height: 20, color: BAND });
  txt("FEE RECEIPT", L + 8, y - 9.5, 9.5, { bold: true, color: ACCENT });
  txt(`No. ${d.receiptNo}`, R - 8, y - 9.5, 9.5, { bold: true, right: true });
  y -= 30;

  // ── Received from (left) · date, payment method (right)
  const colW = (R - L - 24) / 2;
  const kv = (k: string, v: string, x: number, yy: number, bold = false) => {
    txt(k, x, yy, 8, { color: MUTE }); txt(fit(v, 9, colW - 74, bold), x + 74, yy, 9, { bold });
  };
  const classLine = [d.student.className && (/^class\b/i.test(d.student.className) ? d.student.className : `Class ${d.student.className}`), d.student.section && `Section ${d.student.section}`, d.student.roll && `Roll ${d.student.roll}`]
    .filter(Boolean).join("  ·  ") || "—";
  kv("Received from", d.student.name, L, y, true);
  kv("Student ID", d.student.code, L, y - 13);
  kv("Class", classLine, L, y - 26);
  // 5.3b: only when the student was not active when paying ("Graduated student" / "Inactive student").
  if (d.student.status) kv("Status", d.student.status, L, y - 39, true);
  const px = L + colW + 24;
  kv("Date", d.dateText, px, y);
  kv("Payment method", d.method, px, y - 13);
  if (d.reference) kv("Reference", d.reference, px, y - 26);
  y -= (d.student.status ? 39 : 26) + 20;

  // ── Fee lines
  const cAmt = R - 6, cPer = R - 150;
  page.drawRectangle({ x: L, y: y - 5, width: R - L, height: 16, color: BAND });
  txt("#", L + 6, y, 8, { bold: true, color: MUTE }); txt("Description", L + 22, y, 8, { bold: true, color: MUTE });
  txt("Period", cPer, y, 8, { bold: true, color: MUTE }); txt("Amount (৳)", cAmt, y, 8, { bold: true, color: MUTE, right: true });
  y -= 18;
  // Space below the rows: total (18) + in words (18) + dues box (20 under its baseline), then note/void.
  // Everything must stay above the signature lines (sy + 16 leaves room to sign), so the rows that fit
  // are counted here; the rest are summed into one "N more items" line.
  const below = 56 + (d.note ? 14 : 0) + (d.voided ? 20 : 0);
  const fits = Math.max(2, Math.floor((y - below - (b.y + m + 30 + 16)) / ROW_H));
  const shown = d.lines.length > fits ? d.lines.slice(0, fits - 1) : d.lines;
  const row = (n: string, label: string, period: string, amount: string) => {
    txt(n, L + 6, y, 9, { color: MUTE }); txt(fit(label, 9, cPer - L - 30), L + 22, y, 9);
    txt(fit(period, 9, cAmt - cPer - 62), cPer, y, 9); txt(formatBDTFixed(amount).replace("৳", "").trim(), cAmt, y, 9, { right: true });
    y -= 6; hr(L, R, y); y -= 11;
  };
  shown.forEach((l, i) => row(String(i + 1), l.part ? `${l.label} (part)` : l.label, l.period, l.amount));
  if (shown.length < d.lines.length) {
    const rest = d.lines.slice(shown.length);
    row(String(shown.length + 1), `${rest.length} more items`, span(rest[0].period, rest[rest.length - 1].period), sumMoney(rest.map((l) => l.amount)));
  }
  txt("Total", cPer, y, 10, { bold: true }); txt(formatBDTFixed(d.total), cAmt, y, 10.5, { bold: true, right: true });
  y -= 5; hr(cPer - 6, R, y, 0.9, INK); y -= 13;
  txt("In words:", L, y, 8, { color: MUTE }); txt(fit(amountInWords(d.total), 9, R - L - 46, true), L + 46, y, 9, { bold: true });
  y -= 18;

  // ── Dues: previous → this payment → remaining
  const money = (v: string | null) => (v === null ? "Not recorded" : formatBDTFixed(v));
  const dues: [string, string, RGB][] = [["Previous dues", money(d.previousDues), INK], ["This payment", money(d.total), ACCENT], ["Remaining dues", money(d.currentDues), INK]];
  const dw = (R - L) / 3;
  page.drawRectangle({ x: L, y: y - 20, width: R - L, height: 30, borderColor: RULE, borderWidth: 0.6 });
  dues.forEach(([k, v, c], i) => {
    const x = L + dw * i + 8;
    if (i) page.drawLine({ start: { x: L + dw * i, y: y - 20 }, end: { x: L + dw * i, y: y + 10 }, thickness: 0.6, color: RULE });
    txt(k, x, y, 7.5, { color: MUTE }); txt(v, x, y - 13, 9.5, { bold: true, color: c });
  });
  y -= 34;
  if (d.note) { txt("Note", L, y, 8, { color: MUTE }); txt(fit(d.note, 9, R - L - 46), L + 46, y, 9); y -= 14; }

  // ── VOID: watermark + reason (reason as entered, Bengali included)
  if (d.voided) {
    const size = 110, w = wm.widthOfTextAtSize("VOID", size), rad = (28 * Math.PI) / 180;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    page.drawText("VOID", { x: cx - (w / 2) * Math.cos(rad) + (size * 0.35) * Math.sin(rad), y: cy - (w / 2) * Math.sin(rad) - (size * 0.35) * Math.cos(rad),
      size, font: wm, color: RED, opacity: 0.16, rotate: degrees(28) });
    page.drawRectangle({ x: L, y: y - 6, width: R - L, height: 18, borderColor: RED, borderWidth: 0.8 });
    txt(fit(`VOIDED — reason: ${d.voidReason ?? ""}`, 8.5, R - L - 14, true), L + 7, y, 8.5, { bold: true, color: RED });
  }

  // ── Signatures + footer (anchored to the bottom of the copy)
  const sy = b.y + m + 30, sw = 150;
  hr(L, L + sw, sy, 0.7, INK); hr(R - sw, R, sy, 0.7, INK);
  txt("Received by", L, sy - 10, 8, { color: MUTE }); if (d.receivedBy) txt(fit(d.receivedBy, 8.5, sw), L, sy - 21, 8.5);
  txt("Authorized signature", R, sy - 10, 8, { color: MUTE, right: true });
  const foot = `Computer-generated receipt · Printed ${d.printedAt} · CMS — College Management System`;
  txt(foot, (L + R) / 2 - tw(foot, 7) / 2, b.y + m - 6, 7, { color: MUTE });
}

export async function buildReceiptPdf(d: ReceiptData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${d.receiptNo} · Fee Receipt`); pdf.setProducer("CMS — College Management System"); pdf.setCreator("CMS");
  const t = await PdfText.create(pdf); // HarfBuzz-shaped Bengali + Latin, subset fonts
  const wm = await pdf.embedFont(StandardFonts.HelveticaBold); // Latin-only "VOID" watermark
  // Logo: embedded once, drawn on both copies. A file that is not a readable PNG is left out (logged), never fatal:
  // the receipt itself matters more than its logo.
  let logo: PDFImage | null = null;
  if (d.logo?.length) {
    try { logo = await pdf.embedPng(d.logo); } catch (e) { console.error("receipt logo skipped:", (e as Error).message); }
  }
  const page = pdf.addPage([595, 842]); // A4
  copy(page, t, wm, d, { x: 0, y: 421, w: 595, h: 421 }, "STUDENT COPY", logo);
  copy(page, t, wm, d, { x: 0, y: 0, w: 595, h: 421 }, "OFFICE COPY", logo);
  page.drawLine({ start: { x: 14, y: 421 }, end: { x: 581, y: 421 }, thickness: 0.6, color: MUTE, dashArray: [4, 3] });
  const label = "cut here", lw = t.width(label, 7);
  page.drawRectangle({ x: 297.5 - lw / 2 - 5, y: 416, width: lw + 10, height: 10, color: rgb(1, 1, 1) });
  t.draw(page, label, 297.5 - lw / 2, 418.5, { size: 7, color: MUTE });
  t.finish();
  return pdf.save();
}
