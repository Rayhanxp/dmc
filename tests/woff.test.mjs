// Unit tests for src/lib/pdf/woff.ts (WOFF 1.0 → sfnt). Run: npm run test:unit.
import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { FontDecodeError, tableChecksum, woffToSfnt } from "../src/lib/pdf/woff.ts";

let passed = 0, failed = 0;
const ok = (name, cond, extra = "") => { if (cond) passed++; else { failed++; console.log(`FAIL ${name} ${extra}`); } };
const throws = (name, fn, re) => { try { fn(); failed++; console.log(`FAIL ${name}: did not throw`); } catch (e) { ok(name, e instanceof FontDecodeError && re.test(e.message), e.message); } };

const FONTS = [
  "node_modules/@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-400-normal.woff",
  "node_modules/@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-700-normal.woff",
  "node_modules/@fontsource/inter/files/inter-latin-400-normal.woff",
  "node_modules/@fontsource/inter/files/inter-latin-600-normal.woff",
];
const tagStr = (t) => String.fromCharCode(t >>> 24, (t >> 16) & 255, (t >> 8) & 255, t & 255);

function checkSfnt(name, woff, sfnt) {
  const w = new DataView(woff.buffer, woff.byteOffset, woff.byteLength);
  const d = new DataView(sfnt.buffer, sfnt.byteOffset, sfnt.byteLength);
  const n = d.getUint16(4);
  ok(`${name}: flavor kept`, d.getUint32(0) === w.getUint32(4));
  ok(`${name}: table count`, n === w.getUint16(12));
  ok(`${name}: totalSfntSize from the WOFF header`, sfnt.byteLength === w.getUint32(16), `${sfnt.byteLength} vs ${w.getUint32(16)}`);
  let es = 0; while (1 << (es + 1) <= n) es++;
  ok(`${name}: searchRange/entrySelector/rangeShift`, d.getUint16(6) === 16 << es && d.getUint16(8) === es && d.getUint16(10) === n * 16 - (16 << es));
  let prev = -1, allChecksums = true, aligned = true, inside = true;
  const tags = [];
  for (let i = 0; i < n; i++) {
    const p = 12 + 16 * i;
    const tag = d.getUint32(p), sum = d.getUint32(p + 4), off = d.getUint32(p + 8), len = d.getUint32(p + 12);
    tags.push(tagStr(tag));
    if (tag <= prev) { ok(`${name}: directory sorted by tag`, false, tagStr(tag)); }
    prev = tag;
    aligned &&= off % 4 === 0;
    inside &&= off + len <= sfnt.byteLength;
    const data = sfnt.slice(off, off + len);
    if (tagStr(tag) === "head") new DataView(data.buffer).setUint32(8, 0); // checkSumAdjustment is excluded from head's checksum
    if (tableChecksum(data) !== sum) { allChecksums = false; console.log(`  checksum mismatch ${name} ${tagStr(tag)}`); }
  }
  ok(`${name}: every table checksum matches its data (tables inflated intact)`, allChecksums);
  ok(`${name}: table offsets 4-byte aligned`, aligned);
  ok(`${name}: tables inside the file`, inside);
  ok(`${name}: has the tables a PDF TrueType font needs`, ["cmap", "glyf", "head", "hhea", "hmtx", "loca", "maxp"].every((t) => tags.includes(t)), tags.join(","));
}

for (const f of FONTS) {
  const woff = new Uint8Array(readFileSync(f));
  const sfnt = woffToSfnt(woff);
  checkSfnt(f.split("/").pop(), woff, sfnt);
  ok(`${f.split("/").pop()}: an sfnt passes through unchanged`, woffToSfnt(sfnt) === sfnt);
}

// The decoded font is a working font: HarfBuzz shapes Bengali conjuncts with it.
{
  const hb = await import("harfbuzzjs");
  const sfnt = woffToSfnt(new Uint8Array(readFileSync(FONTS[0])));
  const font = new hb.Font(new hb.Face(new hb.Blob(sfnt.slice().buffer)));
  const shape = (t) => { const b = new hb.Buffer(); b.addText(t); b.guessSegmentProperties(); hb.shape(font, b); return b.getGlyphInfos().map((g) => g.codepoint); };
  const ksa = shape("ক্ষ");
  ok("decoded font: ক্ষ shapes to one conjunct glyph", ksa.length === 1 && ksa[0] !== font.nominalGlyph(0x0995), JSON.stringify(ksa));
  const nt = shape("ন্ট");
  ok("decoded font: ন্ট does not fall back to ন + ্ + ট", !(nt.length === 3 && nt[1] === font.nominalGlyph(0x09cd)), JSON.stringify(nt));
  ok("decoded font: no .notdef in ম্যানেজমেন্ট", !shape("ম্যানেজমেন্ট").includes(0));
}

// Hand-made WOFF with one stored and one compressed table, and the error cases.
{
  const t1 = new Uint8Array([1, 2, 3, 4, 5]);           // stored (5 bytes, padded to 8 in the sfnt)
  const t2 = new Uint8Array(200).fill(7);               // compresses well
  const z2 = new Uint8Array(deflateSync(t2));
  const n = 2, dir = 44 + 20 * n, o1 = dir, o2 = dir + 8;
  const size = o2 + ((z2.byteLength + 3) & ~3);
  const buf = new Uint8Array(size), v = new DataView(buf.buffer);
  v.setUint32(0, 0x774f4646); v.setUint32(4, 0x00010000); v.setUint32(8, size); v.setUint16(12, n);
  v.setUint32(16, 12 + 16 * n + 8 + 200);
  // directory deliberately unsorted ('zzzz' before 'aaaa'): the decoder must sort it
  const ent = (i, tag, off, comp, orig, sum) => { const p = 44 + 20 * i; v.setUint32(p, tag); v.setUint32(p + 4, off); v.setUint32(p + 8, comp); v.setUint32(p + 12, orig); v.setUint32(p + 16, sum); };
  ent(0, 0x7a7a7a7a, o1, 5, 5, tableChecksum(t1));
  ent(1, 0x61616161, o2, z2.byteLength, 200, tableChecksum(t2));
  buf.set(t1, o1); buf.set(z2, o2);
  const out = woffToSfnt(buf), d = new DataView(out.buffer);
  ok("synthetic: sorted directory (aaaa first)", d.getUint32(12) === 0x61616161 && d.getUint32(28) === 0x7a7a7a7a);
  const off0 = d.getUint32(20), off1 = d.getUint32(36);
  ok("synthetic: compressed table inflated", d.getUint32(24) === 200 && out.slice(off0, off0 + 200).every((x) => x === 7));
  ok("synthetic: stored table copied, offset aligned", d.getUint32(40) === 5 && off1 % 4 === 0 && out[off1] === 1 && out[off1 + 4] === 5);

  throws("too short", () => woffToSfnt(new Uint8Array(4)), /too short/);
  throws("WOFF2 refused", () => woffToSfnt(new Uint8Array([0x77, 0x4f, 0x46, 0x32, ...new Array(60).fill(0)])), /WOFF2/);
  throws("not a font", () => woffToSfnt(new TextEncoder().encode("<html>not a font at all</html>")), /not a WOFF/);
  const badLen = buf.slice(); new DataView(badLen.buffer).setUint32(8, size + 4);
  throws("length mismatch", () => woffToSfnt(badLen), /length/);
  const badOff = buf.slice(); new DataView(badOff.buffer).setUint32(44 + 4, size + 100);
  throws("table out of range", () => woffToSfnt(badOff), /out of range/);
  const badInflate = buf.slice(); new DataView(badInflate.buffer).setUint32(44 + 20 + 12, 300);
  throws("inflated length checked", () => woffToSfnt(badInflate), /inflate/);
}

console.log(failed ? `woff: ${failed} failed, ${passed} passed` : `woff: ${passed} passed`);
if (failed) process.exit(1);
