import "server-only";
import { PDFDocument, rgb, type PDFPage, type RGB } from "pdf-lib";
import { PdfText } from "./text.ts";
import { formatBDTFixed } from "../money.ts";

// Student statement of account (profile → "Print statement"): every charge with paid / waived / owed, and every
// payment (voided ones struck through with the reason). A4 portrait, as many pages as needed. English labels only;
// user-entered text (names, class, void reasons) printed as entered via HarfBuzz (./text.ts). All sums come from SQL.

export type StatementData = {
  institution: { name: string; address?: string | null; phone?: string | null; eiin?: string | null };
  student: { name: string; code: string; className: string | null; section: string | null; roll: string | null; status: string;
    admittedOn: string | null; guardian: string | null };
  totals: { due: string; paid: string; waived: string; outstanding: string };
  charges: { period: string; label: string; due: string; paid: string; waived: string; outstanding: string }[];
  chargesMore: boolean;
  payments: { date: string; receiptNo: string; method: string; amount: string; voided: boolean; voidReason: string | null }[];
  paymentsMore: boolean;
  dateText: string; printedAt: string;
};

const INK = rgb(0.06, 0.09, 0.16), MUTE = rgb(0.38, 0.43, 0.51), RULE = rgb(0.85, 0.87, 0.91);
const BAND = rgb(0.93, 0.94, 0.98), ACCENT = rgb(0.26, 0.22, 0.79), RED = rgb(0.72, 0.1, 0.1), OK = rgb(0.06, 0.45, 0.28);
const W = 595, H = 842, L = 40, R = W - 40, TOP = H - 40, BOTTOM = 56;
const amt = (v: string) => formatBDTFixed(v).replace("৳", "").trim();
const isZero = (v: string) => /^-?0+(\.0+)?$/.test(v);

export async function buildStatementPdf(d: StatementData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Statement · ${d.student.code}`); pdf.setProducer("CMS — College Management System"); pdf.setCreator("CMS");
  const t = await PdfText.create(pdf);
  const pages: PDFPage[] = [];
  let page!: PDFPage, y = 0;
  const txt = (s: string, x: number, yy: number, size = 9, o: { bold?: boolean; color?: RGB; right?: boolean } = {}) =>
    t.draw(page, s, x, yy, { size, bold: o.bold, color: o.color ?? INK, align: o.right ? "right" : "left" });
  const fit = (s: string, size: number, max: number, bold = false) => {
    if (t.width(s, size, bold) <= max) return s;
    let lo = 0, hi = s.length;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (t.width(s.slice(0, mid) + "…", size, bold) <= max) lo = mid; else hi = mid - 1; }
    return s.slice(0, lo).trimEnd() + "…";
  };
  const hr = (yy: number, th = 0.5, color = RULE) => page.drawLine({ start: { x: L, y: yy }, end: { x: R, y: yy }, thickness: th, color });
  const newPage = () => {
    page = pdf.addPage([W, H]); pages.push(page); y = TOP;
    if (pages.length > 1) { // running head on later pages
      txt(fit(`${d.student.name} · ${d.student.code}`, 9, R - L - 160, true), L, y, 9, { bold: true });
      txt("Statement of account (continued)", R, y, 8, { color: MUTE, right: true });
      y -= 10; hr(y); y -= 18;
    }
  };
  const need = (h: number, head?: () => void) => { if (y - h < BOTTOM) { newPage(); head?.(); } };

  newPage();
  // ── Header
  txt(fit(d.institution.name, 15, R - L - 170, true), L, y, 15, { bold: true });
  txt("STATEMENT OF ACCOUNT", R, y, 10, { bold: true, color: ACCENT, right: true }); y -= 13;
  if (d.institution.address) { txt(fit(d.institution.address, 8.5, R - L - 170), L, y, 8.5, { color: MUTE }); }
  txt(`As of ${d.dateText}`, R, y, 8.5, { color: MUTE, right: true }); y -= 11;
  const contact = [d.institution.phone && `Phone: ${d.institution.phone}`, d.institution.eiin && `EIIN: ${d.institution.eiin}`].filter(Boolean).join("   ·   ");
  if (contact) { txt(contact, L, y, 8.5, { color: MUTE }); y -= 11; }
  y -= 6; hr(y, 0.8, INK); y -= 18;

  // ── Student
  const cls = [d.student.className && (/^class\b/i.test(d.student.className) ? d.student.className : `Class ${d.student.className}`),
    d.student.section && `Section ${d.student.section}`, d.student.roll && `Roll ${d.student.roll}`].filter(Boolean).join("  ·  ") || "—";
  const kv = (k: string, v: string, x: number, yy: number, w: number, bold = false) => { txt(k, x, yy, 8, { color: MUTE }); txt(fit(v, 9.5, w - 80, bold), x + 80, yy, 9.5, { bold }); };
  const half = (R - L) / 2;
  kv("Student", d.student.name, L, y, half, true); kv("Student ID", d.student.code, L + half, y, half); y -= 14;
  kv("Class", cls, L, y, R - L); y -= 14;
  kv("Status", d.student.status, L, y, half); kv("Admitted", d.student.admittedOn ?? "—", L + half, y, half); y -= 14;
  if (d.student.guardian) { kv("Guardian", d.student.guardian, L, y, R - L); y -= 14; }
  y -= 8;

  // ── Summary
  const cards: [string, string, RGB][] = [["Charged", d.totals.due, INK], ["Paid", d.totals.paid, OK], ["Waived", d.totals.waived, MUTE],
    ["Outstanding", d.totals.outstanding, isZero(d.totals.outstanding) ? OK : RED]];
  const cw = (R - L) / 4;
  page.drawRectangle({ x: L, y: y - 26, width: R - L, height: 36, borderColor: RULE, borderWidth: 0.6 });
  cards.forEach(([k, v, c], i) => {
    if (i) page.drawLine({ start: { x: L + cw * i, y: y - 26 }, end: { x: L + cw * i, y: y + 10 }, thickness: 0.6, color: RULE });
    txt(k, L + cw * i + 10, y, 8, { color: MUTE }); txt(formatBDTFixed(v), L + cw * i + 10, y - 16, 11, { bold: true, color: c });
  });
  y -= 50;

  // ── Charges
  const cDue = R - 210, cPaid = R - 140, cWaived = R - 70, cOut = R - 6, cPer = L + 6, cDesc = L + 72;
  const chargesHead = () => {
    page.drawRectangle({ x: L, y: y - 5, width: R - L, height: 16, color: BAND });
    txt("Period", cPer, y, 8, { bold: true, color: MUTE }); txt("Description", cDesc, y, 8, { bold: true, color: MUTE });
    for (const [x, s] of [[cDue, "Charged"], [cPaid, "Paid"], [cWaived, "Waived"], [cOut, "Outstanding"]] as const) txt(s, x, y, 8, { bold: true, color: MUTE, right: true });
    y -= 18;
  };
  need(60); txt("Charges", L, y, 11, { bold: true }); y -= 16; chargesHead();
  if (d.charges.length === 0) { txt("No fees charged yet.", L + 6, y, 9, { color: MUTE }); y -= 16; }
  for (const c of d.charges) {
    need(17, chargesHead);
    txt(c.period, cPer, y, 9); txt(fit(c.label, 9, cDue - cDesc - 70), cDesc, y, 9);
    txt(amt(c.due), cDue, y, 9, { right: true }); txt(amt(c.paid), cPaid, y, 9, { right: true });
    txt(isZero(c.waived) ? "—" : amt(c.waived), cWaived, y, 9, { right: true, color: MUTE });
    txt(isZero(c.outstanding) ? "0.00" : amt(c.outstanding), cOut, y, 9, { right: true, bold: !isZero(c.outstanding), color: isZero(c.outstanding) ? MUTE : RED });
    y -= 5; hr(y); y -= 12;
  }
  if (d.chargesMore) { need(16); txt("Only the first 600 charges are listed; the totals above include all of them.", L + 6, y, 8, { color: MUTE }); y -= 14; }
  need(20, chargesHead);
  txt("Total", cDesc, y, 9.5, { bold: true });
  txt(amt(d.totals.due), cDue, y, 9.5, { bold: true, right: true }); txt(amt(d.totals.paid), cPaid, y, 9.5, { bold: true, right: true });
  txt(amt(d.totals.waived), cWaived, y, 9.5, { bold: true, right: true }); txt(amt(d.totals.outstanding), cOut, y, 9.5, { bold: true, right: true });
  y -= 6; hr(y, 0.8, INK); y -= 26;

  // ── Payments
  const pDate = L + 6, pRec = L + 120, pMet = L + 270, pAmt = R - 6;
  const payHead = () => {
    page.drawRectangle({ x: L, y: y - 5, width: R - L, height: 16, color: BAND });
    txt("Date", pDate, y, 8, { bold: true, color: MUTE }); txt("Receipt", pRec, y, 8, { bold: true, color: MUTE });
    txt("Method", pMet, y, 8, { bold: true, color: MUTE }); txt("Amount (৳)", pAmt, y, 8, { bold: true, color: MUTE, right: true });
    y -= 18;
  };
  need(60); txt("Payments", L, y, 11, { bold: true }); y -= 16; payHead();
  if (d.payments.length === 0) { txt("No payments yet.", L + 6, y, 9, { color: MUTE }); y -= 16; }
  for (const p of d.payments) {
    need(p.voided ? 29 : 17, payHead);
    const c = p.voided ? MUTE : INK;
    txt(p.date, pDate, y, 9, { color: c }); txt(p.receiptNo, pRec, y, 9, { color: c }); txt(p.method, pMet, y, 9, { color: c });
    txt(amt(p.amount), pAmt, y, 9, { right: true, color: c });
    if (p.voided) {
      const w = t.width(amt(p.amount), 9);
      page.drawLine({ start: { x: pAmt - w, y: y + 3 }, end: { x: pAmt, y: y + 3 }, thickness: 0.7, color: MUTE });
      y -= 12; txt(fit(`VOID — ${p.voidReason ?? ""}`, 8, R - pRec), pRec, y, 8, { color: RED });
    }
    y -= 5; hr(y); y -= 12;
  }
  if (d.paymentsMore) { need(16); txt("Only the first 600 payments are listed; the totals above include all of them.", L + 6, y, 8, { color: MUTE }); y -= 14; }
  need(20); txt("Voided payments are not counted in the totals.", L, y, 8, { color: MUTE });

  // ── Footer on every page
  pages.forEach((p, i) => {
    page = p;
    const foot = `Computer-generated statement · Printed ${d.printedAt} · CMS — College Management System`;
    txt(foot, L, 30, 7.5, { color: MUTE });
    txt(`Page ${i + 1} of ${pages.length}`, R, 30, 7.5, { color: MUTE, right: true });
  });
  t.finish();
  return pdf.save();
}
