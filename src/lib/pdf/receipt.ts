import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument, degrees, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import "regenerator-runtime/runtime";
import fontkit from "@pdf-lib/fontkit";

const fontFile = (pkg: string, file: string) => readFileSync(join(/* turbopackIgnore: true */ process.cwd(), "node_modules", pkg, "files", file));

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

const BN = /[ঀ-৿]/;
// Split into runs so Bengali uses the Bengali font and everything else uses Inter.
function runs(text: string): { t: string; bn: boolean }[] {
  const chars = [...text];
  const out: { t: string; bn: boolean }[] = [];
  chars.forEach((ch, i) => {
    let bn = BN.test(ch);
    if (ch === " ") {
      // a space stays with Bengali only when Bengali text is on both sides
      const next = chars.slice(i + 1).find((c) => c !== " ");
      bn = !!out.at(-1)?.bn && !!next && BN.test(next);
    }
    const last = out.at(-1);
    if (last && last.bn === bn) last.t += ch; else out.push({ t: ch, bn });
  });
  return out;
}

export async function buildReceiptPdf(d: ReceiptData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const inter = await pdf.embedFont(fontFile("@fontsource/inter", "inter-latin-400-normal.woff"), { subset: true });
  const interB = await pdf.embedFont(fontFile("@fontsource/inter", "inter-latin-600-normal.woff"), { subset: true });
  const bn = await pdf.embedFont(fontFile("@fontsource/noto-sans-bengali", "noto-sans-bengali-bengali-400-normal.woff"), { subset: true });
  const bnB = await pdf.embedFont(fontFile("@fontsource/noto-sans-bengali", "noto-sans-bengali-bengali-700-normal.woff"), { subset: true });

  const page = pdf.addPage([420, 595]); // A5
  const ink = rgb(0.06, 0.09, 0.16), mute = rgb(0.4, 0.45, 0.53), line = rgb(0.89, 0.91, 0.94);

  const width = (t: string, size: number, bold: boolean) =>
    runs(t).reduce((w, r) => w + (r.bn ? (bold ? bnB : bn) : bold ? interB : inter).widthOfTextAtSize(r.t, size), 0);
  const draw = (p: PDFPage, t: string, x: number, y: number, size = 10, bold = false, color = ink, right = false) => {
    let cx = right ? x - width(t, size, bold) : x;
    for (const r of runs(t)) {
      const f: PDFFont = r.bn ? (bold ? bnB : bn) : bold ? interB : inter;
      p.drawText(r.t, { x: cx, y, size, font: f, color });
      cx += f.widthOfTextAtSize(r.t, size);
    }
  };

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
    const w = interB.widthOfTextAtSize("VOID", 90);
    page.drawText("VOID", { x: 210 - w / 2 * 0.7, y: 300, size: 90, font: interB, color: rgb(0.86, 0.15, 0.15), opacity: 0.22, rotate: degrees(25) });
    draw(page, `Cancelled / বাতিল: ${d.voidReason ?? ""}`, L, y, 9, false, rgb(0.7, 0.1, 0.1));
  }
  draw(page, "Computer-generated receipt. No signature required.", L, 40, 8, false, mute);
  return pdf.save();
}
