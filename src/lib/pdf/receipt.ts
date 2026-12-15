import "server-only";
import { PDFDocument, StandardFonts, degrees, rgb, type PDFPage, type RGB } from "pdf-lib";
import { PdfText } from "./text.ts";

/** Letterhead fields. Optional ones are printed only when the institution has filled them in (Settings). */
export type InstitutionHeader = { name: string; nameBn?: string | null; address?: string | null; phone?: string | null; eiin?: string | null };

/** The lines printed under the institution name, in order. Shared by every PDF (receipts now, reports later). */
export function headerLines(h: InstitutionHeader): { bn: string | null; details: string[] } {
  const contact = [h.phone ? `Phone: ${h.phone}` : null, h.eiin ? `EIIN: ${h.eiin}` : null].filter(Boolean).join("   ·   ");
  return { bn: h.nameBn?.trim() || null, details: [h.address?.trim() || null, contact || null].filter((x): x is string => !!x) };
}

export type ReceiptData = {
  institution: InstitutionHeader; reference?: string | null; receiptNo: string; studentCode: string; studentName: string;
  paidAtText: string; method: string; note: string | null; total: string;
  lines: { label: string; amount: string }[];
  voided: boolean; voidReason: string | null;
};

export async function buildReceiptPdf(d: ReceiptData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${d.receiptNo} · Fee Receipt / ফি রসিদ`);
  pdf.setProducer("Kosh"); pdf.setCreator("Kosh");
  const text = await PdfText.create(pdf); // HarfBuzz-shaped Bengali + Latin, subset fonts

  const page = pdf.addPage([420, 595]); // A5
  const ink = rgb(0.06, 0.09, 0.16), mute = rgb(0.4, 0.45, 0.53), line = rgb(0.89, 0.91, 0.94);

  const width = (t: string, size: number, bold: boolean) => text.width(t, size, bold);
  const draw = (p: PDFPage, t: string, x: number, y: number, size = 10, bold = false, color: RGB = ink, right = false) =>
    text.draw(p, t, x, y, { size, bold, color, align: right ? "right" : "left" });

  const L = 36, R = 384;
  // Greedy word wrap so a long address never runs off the page.
  const wrap = (t: string, size: number, max: number) => {
    const out: string[] = []; let cur = "";
    for (const w of t.split(/\s+/)) {
      const next = cur ? `${cur} ${w}` : w;
      if (cur && width(next, size, false) > max) { out.push(cur); cur = w; } else cur = next;
    }
    if (cur) out.push(cur);
    return out;
  };
  let y = 548;
  const head = headerLines(d.institution);
  draw(page, d.institution.name, L, y, 15, true); y -= 16;
  if (head.bn) { draw(page, head.bn, L, y, 11, true); y -= 14; }
  for (const line of head.details) for (const part of wrap(line, 8.5, R - L)) { draw(page, part, L, y, 8.5, false, mute); y -= 11; }
  y -= 4;
  draw(page, "Fee Receipt / ফি রসিদ", L, y, 9, false, mute); y -= 26;
  draw(page, d.receiptNo, L, y, 13, true);
  draw(page, d.paidAtText, R, y, 9, false, mute, true); y -= 12;
  page.drawLine({ start: { x: L, y }, end: { x: R, y }, thickness: 0.6, color: line }); y -= 20;

  const row = (k: string, v: string) => { draw(page, k, L, y, 9, false, mute); draw(page, v, R, y, 10, false, ink, true); y -= 16; };
  row("Student / শিক্ষার্থী", `${d.studentCode} · ${d.studentName}`);
  row("Method / মাধ্যম", d.method);
  if (d.reference) row("Reference / রেফারেন্স", d.reference);
  if (d.note) row("Note / নোট", d.note);
  y -= 6;
  page.drawLine({ start: { x: L, y: y + 8 }, end: { x: R, y: y + 8 }, thickness: 0.6, color: line });
  y -= 8;
  for (const l of d.lines) { draw(page, l.label, L, y, 10); draw(page, l.amount, R, y, 10, false, ink, true); y -= 16; }
  y -= 4;
  page.drawLine({ start: { x: L, y: y + 10 }, end: { x: R, y: y + 10 }, thickness: 0.8, color: ink });
  draw(page, "Total / মোট", L, y - 6, 11, true); draw(page, d.total, R, y - 6, 12, true, ink, true);
  y -= 34;

  if (d.voided) {
    // Latin-only watermark: a standard PDF font (nothing embedded) is enough.
    const hb = await pdf.embedFont(StandardFonts.HelveticaBold);
    const w = hb.widthOfTextAtSize("VOID", 90);
    page.drawText("VOID", { x: 210 - w / 2 * 0.7, y: 300, size: 90, font: hb, color: rgb(0.86, 0.15, 0.15), opacity: 0.22, rotate: degrees(25) });
    draw(page, `Cancelled / বাতিল: ${d.voidReason ?? ""}`, L, y, 9, false, rgb(0.7, 0.1, 0.1));
  }
  draw(page, "Computer-generated receipt. No signature required.", L, 40, 8, false, mute);
  text.finish();
  return pdf.save();
}
