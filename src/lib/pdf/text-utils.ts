// Pure helpers for PDF text (no I/O, no HarfBuzz): unit-tested in tests/pdf-text.test.mjs.

const BENGALI = /[\u0980-\u09FF\u200C\u200D]/; // Bengali block + ZWNJ/ZWJ
/** Split into runs: Bengali (incl. ZWJ/ZWNJ) vs everything else. A space joins Bengali only between two Bengali runs. */
export function scriptRuns(text: string): { t: string; bn: boolean; start: number }[] {
  const chars = [...text];
  const out: { t: string; bn: boolean; start: number }[] = [];
  let pos = 0;
  chars.forEach((ch, i) => {
    let bn = BENGALI.test(ch);
    if (ch === " ") {
      const next = chars.slice(i + 1).find((c) => c !== " ");
      bn = !!out.at(-1)?.bn && !!next && BENGALI.test(next);
    }
    const last = out.at(-1);
    if (last && last.bn === bn) last.t += ch; else out.push({ t: ch, bn, start: pos });
    pos += ch.length;
  });
  return out;
}

export const hex4 = (n: number) => n.toString(16).padStart(4, "0").toUpperCase();
export const utf16hex = (s: string) => [...s].flatMap((c) => {
  const cp = c.codePointAt(0)!;
  return cp > 0xffff ? [0xd800 + ((cp - 0x10000) >> 10), 0xdc00 + ((cp - 0x10000) & 0x3ff)] : [cp];
}).map(hex4).join("");

/** A ToUnicode CMap for glyph id → text (UTF-16BE; "" → <>), in blocks of at most 100 entries. */
export function cmap(map: Map<number, string>): string {
  const entries = [...map].sort((a, b) => a[0] - b[0]); // "" = the glyph stands for no text (written as <>)
  const blocks: string[] = [];
  for (let i = 0; i < entries.length; i += 100) {
    const part = entries.slice(i, i + 100);
    blocks.push(`${part.length} beginbfchar\n${part.map(([g, t]) => `<${hex4(g)}> <${utf16hex(t)}>`).join("\n")}\nendbfchar`);
  }
  return [
    "/CIDInit /ProcSet findresource begin", "12 dict begin", "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /Adobe-Identity-UCS def", "/CMapType 2 def",
    "1 begincodespacerange", "<0000> <FFFF>", "endcodespacerange",
    ...blocks,
    "endcmap", "CMapName currentdict /CMap defineresource pop", "end", "end",
  ].join("\n");
}
