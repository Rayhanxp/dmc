import { inflateSync } from "node:zlib";

// WOFF 1.0 (https://www.w3.org/TR/WOFF/) → plain sfnt (TrueType/OpenType), which HarfBuzz and the PDF FontFile2 need.
// A WOFF file is an sfnt whose tables are each zlib-compressed (or stored as-is when compression would not help);
// decoding = inflate each table and write a normal sfnt table directory. Pure: no I/O, unit-tested (tests/woff.test.mjs).

const WOFF = 0x774f4646; // 'wOFF'
const WOFF2 = 0x774f4632; // 'wOF2'
const SFNT = new Set([0x00010000, 0x4f54544f /* 'OTTO' */, 0x74727565 /* 'true' */]);

export class FontDecodeError extends Error {}

/** Returns an sfnt for a WOFF 1.0 input; an sfnt input is returned unchanged. WOFF2 and anything else throw. */
export function woffToSfnt(input: Uint8Array): Uint8Array {
  if (input.byteLength < 12) throw new FontDecodeError("font file too short");
  const d = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const sig = d.getUint32(0);
  if (SFNT.has(sig)) return input;
  if (sig === WOFF2) throw new FontDecodeError("WOFF2 is not supported (use the .woff or .ttf file)");
  if (sig !== WOFF) throw new FontDecodeError("not a WOFF or sfnt font");
  if (input.byteLength < 44) throw new FontDecodeError("WOFF header truncated");
  if (d.getUint32(8) !== input.byteLength) throw new FontDecodeError("WOFF length does not match the file size");

  const flavor = d.getUint32(4);
  const n = d.getUint16(12);
  if (n === 0 || 44 + n * 20 > input.byteLength) throw new FontDecodeError("WOFF table directory truncated");

  const tables: { tag: number; checksum: number; data: Uint8Array }[] = [];
  for (let i = 0; i < n; i++) {
    const o = 44 + i * 20;
    const tag = d.getUint32(o), off = d.getUint32(o + 4), comp = d.getUint32(o + 8), orig = d.getUint32(o + 12), checksum = d.getUint32(o + 16);
    if (off + comp > input.byteLength || comp > orig) throw new FontDecodeError("WOFF table out of range");
    const raw = input.subarray(off, off + comp);
    const data = comp < orig ? new Uint8Array(inflateSync(raw)) : raw;
    if (data.byteLength !== orig) throw new FontDecodeError("WOFF table did not inflate to its stated length");
    tables.push({ tag, checksum, data });
  }
  // sfnt requires the directory sorted by tag; data offsets 4-byte aligned.
  tables.sort((a, b) => a.tag - b.tag);

  let size = 12 + 16 * n;
  const offsets = tables.map((t) => { const o = size; size += (t.data.byteLength + 3) & ~3; return o; });
  const out = new Uint8Array(size);
  const w = new DataView(out.buffer);
  let es = 0;
  while (1 << (es + 1) <= n) es++;
  w.setUint32(0, flavor);
  w.setUint16(4, n);
  w.setUint16(6, 16 << es); // searchRange
  w.setUint16(8, es); // entrySelector
  w.setUint16(10, n * 16 - (16 << es)); // rangeShift
  tables.forEach((t, i) => {
    const p = 12 + 16 * i;
    w.setUint32(p, t.tag);
    w.setUint32(p + 4, t.checksum);
    w.setUint32(p + 8, offsets[i]);
    w.setUint32(p + 12, t.data.byteLength);
    out.set(t.data, offsets[i]);
  });
  return out;
}

/** sfnt table checksum (sum of big-endian uint32 words, zero-padded). Exported for the unit test. */
export function tableChecksum(data: Uint8Array): number {
  let sum = 0;
  const padded = new Uint8Array((data.byteLength + 3) & ~3);
  padded.set(data);
  const v = new DataView(padded.buffer);
  for (let i = 0; i < padded.byteLength; i += 4) sum = (sum + v.getUint32(i)) >>> 0;
  return sum;
}
