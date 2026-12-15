import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Font subsetting with HarfBuzz's hb-subset (harfbuzzjs ships `harfbuzz-subset.wasm` but no JS wrapper for it).
// The wasm has no imports, so it is instantiated directly and driven through its C exports.
// Glyph ids are RETAINED (HB_SUBSET_FLAGS_RETAIN_GIDS): the ids HarfBuzz's shaper produced stay valid in the subset,
// so the PDF can use them as CIDs with an Identity CIDToGIDMap. Unused glyphs become empty; the file stays small.

type Exports = {
  memory: WebAssembly.Memory;
  malloc(n: number): number; free(p: number): void;
  hb_blob_create(data: number, len: number, mode: number, user: number, destroy: number): number;
  hb_blob_destroy(b: number): void; hb_blob_get_data(b: number, lenPtr: number): number;
  hb_face_create(blob: number, index: number): number; hb_face_destroy(f: number): void; hb_face_reference_blob(f: number): number;
  hb_set_add(s: number, v: number): void;
  hb_subset_input_create_or_fail(): number; hb_subset_input_destroy(i: number): void;
  hb_subset_input_glyph_set(i: number): number; hb_subset_input_unicode_set(i: number): number;
  hb_subset_input_set(i: number, which: number): number; hb_subset_input_set_flags(i: number, flags: number): void;
  hb_subset_or_fail(face: number, input: number): number;
};

const MEMORY_MODE_WRITABLE = 2;
const FLAG_NO_HINTING = 0x1, FLAG_RETAIN_GIDS = 0x2;
const SETS_DROP_TABLE_TAG = 3;
// Shaping already happened; the PDF only draws glyph ids, so the layout tables are dead weight.
const DROP = ["GSUB", "GPOS", "GDEF", "DSIG"];
const tag = (s: string) => ((s.charCodeAt(0) << 24) | (s.charCodeAt(1) << 16) | (s.charCodeAt(2) << 8) | s.charCodeAt(3)) >>> 0;

let instance: Exports | null = null;
function wasm(): Exports {
  if (!instance) {
    const bytes = readFileSync(join(/* turbopackIgnore: true */ process.cwd(), "node_modules", "harfbuzzjs", "dist", "harfbuzz-subset.wasm"));
    instance = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports as unknown as Exports;
  }
  return instance;
}

export class SubsetError extends Error {}

/**
 * The font reduced to `glyphs` (plus .notdef and any composite components), glyph ids unchanged.
 * `unicodes` keeps cmap entries for those characters (a fallback for viewers that look at the cmap).
 */
export function subsetFont(sfnt: Uint8Array, glyphs: Iterable<number>, unicodes: Iterable<number> = []): Uint8Array {
  const x = wasm();
  const ptr = x.malloc(sfnt.byteLength);
  let blob = 0, face = 0, input = 0, out = 0, outBlob = 0;
  try {
    new Uint8Array(x.memory.buffer, ptr, sfnt.byteLength).set(sfnt);
    blob = x.hb_blob_create(ptr, sfnt.byteLength, MEMORY_MODE_WRITABLE, 0, 0);
    face = x.hb_face_create(blob, 0);
    input = x.hb_subset_input_create_or_fail();
    if (!input) throw new SubsetError("hb_subset_input_create_or_fail failed");
    const gs = x.hb_subset_input_glyph_set(input);
    x.hb_set_add(gs, 0);
    for (const g of glyphs) x.hb_set_add(gs, g);
    const us = x.hb_subset_input_unicode_set(input);
    for (const u of unicodes) x.hb_set_add(us, u);
    const drop = x.hb_subset_input_set(input, SETS_DROP_TABLE_TAG);
    for (const t of DROP) x.hb_set_add(drop, tag(t));
    x.hb_subset_input_set_flags(input, FLAG_NO_HINTING | FLAG_RETAIN_GIDS);
    out = x.hb_subset_or_fail(face, input);
    if (!out) throw new SubsetError("hb_subset_or_fail failed");
    outBlob = x.hb_face_reference_blob(out);
    const lenPtr = x.malloc(4);
    try {
      const data = x.hb_blob_get_data(outBlob, lenPtr);
      const len = new DataView(x.memory.buffer).getUint32(lenPtr, true);
      if (!data || !len) throw new SubsetError("subset produced an empty font");
      return new Uint8Array(x.memory.buffer, data, len).slice(); // copy out before the wasm memory is reused
    } finally { x.free(lenPtr); }
  } finally {
    if (outBlob) x.hb_blob_destroy(outBlob);
    if (out) x.hb_face_destroy(out);
    if (input) x.hb_subset_input_destroy(input);
    if (face) x.hb_face_destroy(face);
    if (blob) x.hb_blob_destroy(blob);
    x.free(ptr);
  }
}
