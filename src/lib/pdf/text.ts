import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PDFHexString, PDFName, PDFOperator, PDFNumber, PDFString, beginText, endText, popGraphicsState, pushGraphicsState, setFillingColor,
  setFontAndSize, setTextMatrix, type Color, type PDFDocument, type PDFPage, type PDFRef,
} from "pdf-lib";
import { subsetFont } from "./subset.ts";
import { cmap, hex4, scriptRuns, utf16hex } from "./text-utils.ts";
import { woffToSfnt } from "./woff.ts";

// Text for PDFs, shaped by HarfBuzz (harfbuzzjs) so Bengali conjuncts and vowel signs are right ("ম্যানেজমেন্ট", "ক্ষ").
// pdf-lib/fontkit cannot shape Bengali; here pdf-lib only writes the PDF objects. Per document:
//   draw()   shapes each run with the full font and writes glyph ids (CIDs = glyph ids, Identity-H);
//   finish() subsets each used font to exactly those glyphs (hb-subset, ids retained) and writes the font objects:
//            Type0 → CIDFontType2 with real widths (W) for every glyph drawn, a ToUnicode map, and FontFile2.
// Every draw() is wrapped in a marked-content span with /ActualText = the original string, so copy/search gives
// the exact Bengali even where a glyph cannot map back to one character (conjuncts, reordered vowel signs).

type Hb = typeof import("harfbuzzjs");
export type FontKey = "bn" | "bnBold" | "latin" | "latinBold";

// Literal paths (one readFileSync each) so the deployment file tracer ships exactly these four files.
const cwd = () => process.cwd();
const FILES: Record<FontKey, { read: () => Buffer; ps: string }> = {
  bn: { ps: "NotoSansBengali-Regular", read: () => readFileSync(join(/* turbopackIgnore: true */ cwd(), "node_modules/@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-400-normal.woff")) },
  bnBold: { ps: "NotoSansBengali-Bold", read: () => readFileSync(join(/* turbopackIgnore: true */ cwd(), "node_modules/@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-700-normal.woff")) },
  latin: { ps: "Inter-Regular", read: () => readFileSync(join(/* turbopackIgnore: true */ cwd(), "node_modules/@fontsource/inter/files/inter-latin-400-normal.woff")) },
  latinBold: { ps: "Inter-SemiBold", read: () => readFileSync(join(/* turbopackIgnore: true */ cwd(), "node_modules/@fontsource/inter/files/inter-latin-600-normal.woff")) },
};

type Loaded = {
  sfnt: Uint8Array; font: InstanceType<Hb["Font"]>; upem: number; ps: string;
  ascent: number; descent: number; capHeight: number; bbox: [number, number, number, number];
};

// Fonts and HarfBuzz are loaded once per server process (they never change); documents only keep what they used.
let loading: Promise<{ hb: Hb; fonts: Record<FontKey, Loaded> }> | null = null;
function engine() {
  loading ??= (async () => {
    const hb = await import("harfbuzzjs");
    const fonts = {} as Record<FontKey, Loaded>;
    for (const key of Object.keys(FILES) as FontKey[]) {
      const f = FILES[key];
      const sfnt = woffToSfnt(new Uint8Array(f.read()));
      const face = new hb.Face(new hb.Blob(sfnt.slice().buffer));
      const font = new hb.Font(face);
      const head = new DataView(face.referenceTable("head")!.slice().buffer);
      const os2 = face.referenceTable("OS/2");
      const ext = font.hExtents();
      const capHeight = os2 && os2.byteLength >= 90 && new DataView(os2.slice().buffer).getUint16(0) >= 2
        ? new DataView(os2.slice().buffer).getInt16(88) : ext.ascender;
      fonts[key] = {
        sfnt, font, upem: face.upem, ps: f.ps, ascent: ext.ascender, descent: ext.descender, capHeight,
        bbox: [head.getInt16(36), head.getInt16(38), head.getInt16(40), head.getInt16(42)],
      };
    }
    return { hb, fonts };
  })();
  loading.catch(() => { loading = null; }); // a failed load is retried by the next request
  return loading;
}

type Glyph = { gid: number; x: number; y: number; adv: number; plain: boolean };
type Used = { gids: Set<number>; unicodes: Set<number>; toUnicode: Map<number, string>; ref: PDFRef };

export type DrawOptions = { size?: number; bold?: boolean; color?: Color; align?: "left" | "right" };

export class PdfText {
  private used = new Map<FontKey, Used>();
  private names = new WeakMap<PDFPage, Map<FontKey, PDFName>>(); // a page's resource name for each font
  private pdf: PDFDocument; private hb: Hb; private fonts: Record<FontKey, Loaded>;
  // (plain fields, not parameter properties: Node's type stripping runs this file in the unit test)
  private constructor(pdf: PDFDocument, hb: Hb, fonts: Record<FontKey, Loaded>) { this.pdf = pdf; this.hb = hb; this.fonts = fonts; }

  static async create(pdf: PDFDocument): Promise<PdfText> {
    const { hb, fonts } = await engine();
    return new PdfText(pdf, hb, fonts);
  }

  private shape(key: FontKey, text: string) {
    const f = this.fonts[key];
    const buf = new this.hb.Buffer();
    try {
      buf.addText(text);
      buf.guessSegmentProperties();
      this.hb.shape(f.font, buf);
      return { infos: buf.getGlyphInfos(), pos: buf.getGlyphPositions() };
    } finally { buf.reset(); } // harfbuzzjs frees the wasm buffer when the object is garbage-collected
  }

  /** Shaped glyphs of `text` in font units of each run's font, with the run's font. */
  private layout(text: string, bold: boolean) {
    const runs: { key: FontKey; text: string; glyphs: Glyph[]; clusters: number[]; width: number }[] = [];
    for (const r of scriptRuns(text)) {
      const key: FontKey = r.bn ? (bold ? "bnBold" : "bn") : bold ? "latinBold" : "latin";
      const f = this.fonts[key];
      const { infos, pos } = this.shape(key, r.t);
      let pen = 0;
      const glyphs = infos.map((g, i) => {
        const p = pos[i];
        const adv = f.font.glyphHAdvance(g.codepoint);
        const gl = { gid: g.codepoint, x: pen + p.xOffset, y: p.yOffset, adv: p.xAdvance, plain: p.xOffset === 0 && p.yOffset === 0 && p.xAdvance === adv };
        pen += p.xAdvance;
        return gl;
      });
      runs.push({ key, text: r.t, glyphs, clusters: infos.map((g) => g.cluster), width: pen });
    }
    return runs;
  }

  /** Width in points (shaped, so it matches what draw() puts on the page). */
  width(text: string, size = 10, bold = false): number {
    return this.layout(text, bold).reduce((w, r) => w + (r.width * size) / this.fonts[r.key].upem, 0);
  }

  private use(key: FontKey): Used {
    let u = this.used.get(key);
    if (!u) {
      u = { gids: new Set(), unicodes: new Set(), toUnicode: new Map(), ref: this.pdf.context.nextRef() };
      this.used.set(key, u);
    }
    return u;
  }

  /** Remembers what each glyph stands for (ToUnicode). Exact where a glyph is one character; conjunct glyphs get the
   *  rest of their cluster. Copy/search uses /ActualText first, so this is only a fallback. */
  private learn(u: Used, f: Loaded, text: string, glyphs: Glyph[], clusters: number[]) {
    const starts = [...new Set(clusters)].sort((a, b) => a - b);
    for (const c of starts) {
      const end = starts.find((s) => s > c) ?? text.length;
      const chars = [...text.slice(c, end)];
      const idx = clusters.map((cl, i) => (cl === c ? i : -1)).filter((i) => i >= 0);
      if (idx.length === 1) { if (!u.toUnicode.has(glyphs[idx[0]].gid)) u.toUnicode.set(glyphs[idx[0]].gid, chars.join("")); continue; }
      const left = [...chars];
      const rest: number[] = [];
      for (const i of idx) {
        const gid = glyphs[i].gid;
        const nominal = (ch: string) => f.font.nominalGlyph(ch.codePointAt(0)!) === gid;
        const k = left.findIndex(nominal);
        if (k >= 0) { if (!u.toUnicode.has(gid)) u.toUnicode.set(gid, left[k]); left.splice(k, 1); continue; }
        // A two-part vowel sign (ো = ে + া, ৌ = ে + ৗ) is drawn as its canonical parts: match one part.
        const d = left.findIndex((ch) => [...ch.normalize("NFD")].length > 1 && [...ch.normalize("NFD")].some(nominal));
        if (d >= 0) {
          const parts = [...left[d].normalize("NFD")];
          const p = parts.findIndex(nominal);
          if (!u.toUnicode.has(gid)) u.toUnicode.set(gid, parts[p]);
          parts.splice(p, 1);
          left.splice(d, 1, ...parts);
          continue;
        }
        rest.push(gid);
      }
      // Unmatched glyphs (conjunct parts): the first carries the remaining characters, the others carry nothing,
      // so a viewer without ActualText support (pdf.js) shows no stray symbols (an empty mapping makes pdf.js fall back
      // to the raw glyph id, so they map to U+200B ZERO WIDTH SPACE).
      rest.forEach((gid, j) => { if (!u.toUnicode.has(gid)) u.toUnicode.set(gid, j === 0 ? left.join("") : "\u200B"); });
    }
    for (const ch of chars1to1(text, f)) u.unicodes.add(ch);
  }

  /** Draws `text` at (x, y) baseline; `align: "right"` makes x the right edge. Returns the width drawn. */
  draw(page: PDFPage, text: string, x: number, y: number, o: DrawOptions = {}): number {
    const size = o.size ?? 10, bold = o.bold ?? false;
    if (!text) return 0;
    const runs = this.layout(text, bold);
    const total = runs.reduce((w, r) => w + (r.width * size) / this.fonts[r.key].upem, 0);
    let cx = o.align === "right" ? x - total : x;
    const ops: PDFOperator[] = [
      pushGraphicsState(),
      // pdf-lib's operand type omits dictionaries, but BDC takes one (PDF 32000 §14.6); it serializes correctly.
      PDFOperator.of("BDC" as never, [PDFName.of("Span"), this.pdf.context.obj({ ActualText: PDFHexString.of(`FEFF${utf16hex(text)}`) }) as never]),
      beginText(),
    ];
    if (o.color) ops.push(setFillingColor(o.color));
    for (const r of runs) {
      const f = this.fonts[r.key], u = this.use(r.key), k = size / f.upem;
      let names = this.names.get(page);
      if (!names) { names = new Map(); this.names.set(page, names); }
      let name = names.get(r.key);
      if (!name) { name = page.node.newFontDictionary(`Kosh-${r.key}`, u.ref); names.set(r.key, name); }
      ops.push(setFontAndSize(name, size));
      this.learn(u, f, r.text, r.glyphs, r.clusters);
      // Segments: consecutive glyphs at their natural spot go in one TJ (advance corrections as TJ numbers);
      // a glyph moved by GPOS (marks, offsets) is placed on its own with an absolute text matrix.
      let seg: (PDFHexString | PDFNumber)[] = [];
      const flush = () => { if (seg.length) ops.push(PDFOperator.of("TJ" as never, [this.pdf.context.obj(seg)])); seg = []; };
      r.glyphs.forEach((g) => {
        u.gids.add(g.gid);
        if (g.plain) {
          if (!seg.length) ops.push(setTextMatrix(1, 0, 0, 1, cx + g.x * k, y));
          seg.push(PDFHexString.of(hex4(g.gid)));
        } else {
          flush();
          ops.push(setTextMatrix(1, 0, 0, 1, cx + g.x * k, y + g.y * k));
          ops.push(PDFOperator.of("TJ" as never, [this.pdf.context.obj([PDFHexString.of(hex4(g.gid))])]));
        }
      });
      flush();
      cx += r.width * k;
    }
    ops.push(endText(), PDFOperator.of("EMC" as never), popGraphicsState());
    page.pushOperators(...ops);
    return total;
  }

  /** Writes the fonts (subset to the glyphs drawn). Call once, after the last draw() and before pdf.save(). */
  finish(): void {
    let n = 0;
    for (const [key, u] of this.used) {
      const f = this.fonts[key];
      const file = subsetFont(f.sfnt, u.gids, u.unicodes);
      const s = 1000 / f.upem;
      const base = `${"KOSH" + String.fromCharCode(65 + Math.floor(n / 26), 65 + (n % 26))}+${f.ps}`;
      n++;
      const ctx = this.pdf.context;
      const fontFile = ctx.register(ctx.flateStream(file, { Length1: file.byteLength }));
      const descriptor = ctx.register(ctx.obj({
        Type: "FontDescriptor", FontName: base, Flags: 4,
        FontBBox: f.bbox.map((v) => Math.round(v * s)), ItalicAngle: 0,
        Ascent: Math.round(f.ascent * s), Descent: Math.round(f.descent * s), CapHeight: Math.round(f.capHeight * s), StemV: 80,
        FontFile2: fontFile,
      }));
      const gids = [...u.gids].sort((a, b) => a - b);
      const W: (number | number[])[] = [];
      for (let i = 0; i < gids.length; i++) {
        const w = Math.round(f.font.glyphHAdvance(gids[i]) * s);
        const last = W.at(-1);
        if (i > 0 && gids[i] === gids[i - 1] + 1 && Array.isArray(last)) last.push(w); else W.push(gids[i], [w]);
      }
      const cid = ctx.register(ctx.obj({
        Type: "Font", Subtype: "CIDFontType2", BaseFont: base,
        CIDSystemInfo: { Registry: PDFString.of("Adobe"), Ordering: PDFString.of("Identity"), Supplement: 0 },
        FontDescriptor: descriptor, W, CIDToGIDMap: "Identity", DW: 0,
      }));
      const toUnicode = ctx.register(ctx.flateStream(cmap(u.toUnicode)));
      ctx.assign(u.ref, ctx.obj({
        Type: "Font", Subtype: "Type0", BaseFont: base, Encoding: "Identity-H", DescendantFonts: [cid], ToUnicode: toUnicode,
      }));
    }
  }
}

/** Characters of `text` that the font draws with one nominal glyph (kept in the subset's cmap as a fallback). */
function chars1to1(text: string, f: Loaded): number[] {
  return [...text].map((c) => c.codePointAt(0)!).filter((cp) => (f.font.nominalGlyph(cp) ?? 0) > 0);
}
