// Unit tests for PDF text: src/lib/pdf/text-utils.ts (pure) and an end-to-end receipt (HarfBuzz shaping, hb-subset,
// font objects, ActualText). Run with --conditions=react-server so `server-only` resolves (npm run test:unit does).
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFRef, decodePDFRawStream } from "pdf-lib";
import { readFileSync } from "node:fs";
import { cmap, scriptRuns, utf16hex } from "../src/lib/pdf/text-utils.ts";
import { woffToSfnt } from "../src/lib/pdf/woff.ts";
import { buildReceiptPdf } from "../src/lib/pdf/receipt.ts";

let passed = 0, failed = 0;
const eq = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) passed++;
  else { failed++; console.log(`FAIL ${name}\n  got:  ${JSON.stringify(got)}\n  want: ${JSON.stringify(want)}`); }
};
const ok = (name, cond, extra = "") => { if (cond) passed++; else { failed++; console.log(`FAIL ${name} ${extra}`); } };

// ── scriptRuns: Bengali vs other; a space stays Bengali only between Bengali words ──
eq("runs: mixed label", scriptRuns("Student / শিক্ষার্থী").map((r) => [r.t, r.bn]), [["Student / ", false], ["শিক্ষার্থী", true]]);
eq("runs: Bengali phrase keeps its spaces", scriptRuns("ভালুকা বিজনেস কলেজ").map((r) => [r.t, r.bn]), [["ভালুকা বিজনেস কলেজ", true]]);
eq("runs: Bengali then Latin", scriptRuns("পরীক্ষা ফি (Exam fee)").map((r) => [r.t, r.bn]), [["পরীক্ষা ফি", true], [" (Exam fee)", false]]);
eq("runs: taka sign is Bengali, digits Latin", scriptRuns("৳ 3,500.00").map((r) => [r.t, r.bn]), [["৳", true], [" 3,500.00", false]]);
eq("runs: ZWNJ stays in the Bengali run", scriptRuns("র‌্যাব").length, 1);
eq("runs: UTF-16 start offsets", scriptRuns("ab কখ cd").map((r) => r.start), [0, 3, 5]);
eq("runs: empty", scriptRuns(""), []);

// ── utf16hex / cmap ──
eq("utf16hex: Bengali", utf16hex("ক্ষ"), "099509CD09B7");
eq("utf16hex: astral → surrogate pair", utf16hex("😀"), "D83DDE00");
const cm = cmap(new Map([[5, "ক"], [2, ""], [300, "ক্ষ"]]));
ok("cmap: sorted bfchar, empty → <>", cm.includes("3 beginbfchar\n<0002> <>\n<0005> <0995>\n<012C> <099509CD09B7>\nendbfchar"), cm);
const big = cmap(new Map(Array.from({ length: 250 }, (_, i) => [i, "a"])));
eq("cmap: blocks of at most 100", (big.match(/beginbfchar/g) ?? []).length, 3);
ok("cmap: header + codespace", cm.includes("/CMapName /Adobe-Identity-UCS def") && cm.includes("<0000> <FFFF>"));

// ── End-to-end receipt (voucher Variant B: English labels, user text as entered) ──
const STUDENT = "ক্ষ ন্ট স্ট্রি জ্ঞ";
const NOTE = "কৌ র্ক ক্ষমা";
const base = {
  institution: { name: "Valuka Business Management College", address: "Valuka, Mymensingh", phone: "01700-000000", eiin: "136124" },
  receiptNo: "VBM-004-2026-000001", dateText: "15 Dec 2026, 10:30",
  student: { name: STUDENT, code: "VBM-0001", className: "একাদশ", section: "A", roll: "7" },
  lines: [{ label: "Monthly Tuition Fee", period: "Dec 2026", amount: "3500.00", part: false }],
  total: "3500.00", method: "bKash", reference: "TRX-1", previousDues: "5000.00", currentDues: "1500.00",
  note: NOTE, receivedBy: "Kamal", printedAt: "15 Dec 2026, 10:31",
};
const t0 = performance.now();
const bytes = await buildReceiptPdf({ ...base, voided: true, voidReason: "ভুল শিক্ষার্থী" });
const coldMs = performance.now() - t0;
const t1 = performance.now();
await buildReceiptPdf({ ...base, student: { ...base.student, name: "ম্যানেজমেন্ট" }, note: null, previousDues: null, currentDues: null,
  voided: false, voidReason: null });
const warmMs = performance.now() - t1;

const doc = await PDFDocument.load(bytes);
const ctx = doc.context;
const look = (v) => (v instanceof PDFRef ? ctx.lookup(v) : v);
const fonts = [];
for (const [, obj] of ctx.enumerateIndirectObjects()) {
  if (obj instanceof PDFDict && obj.get(PDFName.of("Subtype")) === PDFName.of("Type0")) fonts.push(obj);
}
eq("4 shaped fonts (bn, bn bold, latin, latin bold)", fonts.length, 4);
const page = doc.getPage(0);
const resFonts = look(page.node.Resources().get(PDFName.of("Font")));
const byResName = new Map(resFonts.entries().map(([k, v]) => [k.asString().slice(1), look(v)]));

const glyphsUsed = new Map(); // Type0 dict → Set<gid>
const content = page.node.Contents();
const streams = content instanceof PDFArray ? content.asArray().map(look) : [look(content)];
const text = streams.map((s) => Buffer.from(decodePDFRawStream(s).decode()).toString("latin1")).join("\n");
let cur = null;
for (const tok of text.matchAll(/\/(\S+) [\d.]+ Tf|<([0-9A-F]{4})>|\/ActualText <FEFF([0-9A-F]*)>/g)) {
  if (tok[1]) cur = byResName.get(tok[1]) ?? null;
  else if (tok[2] && cur) { if (!glyphsUsed.has(cur)) glyphsUsed.set(cur, new Set()); glyphsUsed.get(cur).add(parseInt(tok[2], 16)); }
}
const actual = [...text.matchAll(/\/ActualText <FEFF([0-9A-F]*)>/g)].map((m) => Buffer.from(m[1], "hex").swap16().toString("utf16le"));
for (const s of [STUDENT, NOTE, "Class একাদশ  ·  Section A  ·  Roll 7", "VOIDED — reason: ভুল শিক্ষার্থী", "Three thousand five hundred taka only",
  "STUDENT COPY", "OFFICE COPY", "Previous dues", "Remaining dues"]) ok(`ActualText keeps "${s}" exactly`, actual.includes(s), JSON.stringify(actual.slice(0, 4)));

for (const f of fonts) {
  const base = f.get(PDFName.of("BaseFont")).asString();
  ok(`${base}: subset tag`, /^\/[A-Z]{6}\+/.test(base));
  ok(`${base}: Identity-H`, f.get(PDFName.of("Encoding")) === PDFName.of("Identity-H"));
  ok(`${base}: ToUnicode`, look(f.get(PDFName.of("ToUnicode"))) instanceof PDFRawStream);
  const cid = look(look(f.get(PDFName.of("DescendantFonts"))).get(0));
  eq(`${base}: CIDFontType2`, cid.get(PDFName.of("Subtype")).asString(), "/CIDFontType2");
  const W = look(cid.get(PDFName.of("W"))).asArray().map(look);
  const widths = new Map();
  for (let i = 0; i < W.length; i += 2) W[i + 1].asArray().forEach((w, j) => widths.set(W[i].asNumber() + j, w.asNumber()));
  const used = glyphsUsed.get(f) ?? new Set();
  ok(`${base}: draws glyphs`, used.size > 0);
  ok(`${base}: a width for every glyph drawn (incl. conjunct glyphs)`, [...used].every((g) => widths.has(g)), [...used].filter((g) => !widths.has(g)).join(","));
  const file = look(look(cid.get(PDFName.of("FontDescriptor"))).get(PDFName.of("FontFile2")));
  const ttf = decodePDFRawStream(file).decode();
  ok(`${base}: embedded font subset is small (${(ttf.byteLength / 1024).toFixed(1)} KB)`, ttf.byteLength < 40 * 1024);
}

// The subset keeps the shaped conjunct glyphs: draw ক্ষ with the subset font and it is still one non-empty glyph.
{
  const hb = await import("harfbuzzjs");
  const bnFont = fonts.find((f) => f.get(PDFName.of("BaseFont")).asString().endsWith("NotoSansBengali-Regular"));
  const cid = look(look(bnFont.get(PDFName.of("DescendantFonts"))).get(0));
  const ttf = decodePDFRawStream(look(look(cid.get(PDFName.of("FontDescriptor"))).get(PDFName.of("FontFile2")))).decode();
  const font = new hb.Font(new hb.Face(new hb.Blob(ttf.slice().buffer)));
  const orig = new hb.Font(new hb.Face(new hb.Blob(woffToSfnt(new Uint8Array(readFileSync(
    "node_modules/@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-400-normal.woff"))).slice().buffer)));
  const used = [...glyphsUsed.get(bnFont)];
  const lost = used.filter((g) => font.glyphToPath(g) !== orig.glyphToPath(g));
  ok(`subset: all ${used.length} glyphs drawn keep their exact outline (ids retained)`, lost.length === 0, lost.join(","));
  const unused = Array.from({ length: 50 }, (_, i) => i + 400).filter((g) => !used.includes(g) && orig.glyphToPath(g));
  ok("subset: glyphs not drawn are dropped", unused.length > 0 && unused.every((g) => font.glyphToPath(g) === ""));
  ok("subset: ক্ষ is one conjunct glyph and it is in the subset", (() => {
    const b = new hb.Buffer(); b.addText("ক্ষ"); b.guessSegmentProperties(); hb.shape(orig, b);
    const g = b.getGlyphInfos().map((x) => x.codepoint); return g.length === 1 && used.includes(g[0]);
  })());
}

ok("receipt: A4, one page with both copies", doc.getPageCount() === 1 && Math.round(page.getWidth()) === 595 && Math.round(page.getHeight()) === 842);
ok(`receipt PDF is small (${(bytes.length / 1024).toFixed(1)} KB)`, bytes.length < 60 * 1024);

console.log(failed ? `pdf-text: ${failed} failed, ${passed} passed` : `pdf-text: ${passed} passed (receipt ${(bytes.length / 1024).toFixed(1)} KB; builds ${coldMs.toFixed(0)} ms + ${warmMs.toFixed(0)} ms)`);
if (failed) process.exit(1);
