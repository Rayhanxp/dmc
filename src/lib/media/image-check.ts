// Server-side check of an uploaded image (the browser already compressed it; this trusts nothing it says).
// The type comes from the file's first bytes (magic bytes), never from its name or declared type; the size from the
// bytes received; the width and height from the image header. Pure: no Node or Next imports, so unit tests run it.

export type ImageKind = "webp" | "jpeg" | "png";
/** main: student / profile photo (≤ 512 px). thumb: list thumbnail (≤ 128 px). logo: ≤ 256 px. logoPdf: PNG for receipts. */
export type ImageRole = "main" | "thumb" | "logo" | "logoPdf";
export type CheckError = "too_large" | "wrong_type" | "bad_size" | "empty";

export const MAX_BYTES = 150 * 1024;
const RULES: Record<ImageRole, { kinds: ImageKind[]; min: number; max: number }> = {
  main: { kinds: ["webp", "jpeg"], min: 64, max: 512 },
  thumb: { kinds: ["webp", "jpeg"], min: 32, max: 128 },
  logo: { kinds: ["webp", "jpeg"], min: 64, max: 256 },
  logoPdf: { kinds: ["png"], min: 32, max: 128 },
};

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));

export function sniff(b: Uint8Array): ImageKind | null {
  if (b.length >= 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "webp";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 3) === "PNG" && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "png";
  return null;
}

/** Width and height from the header, or null when the header is not what the type promises. */
export function dimensions(b: Uint8Array, kind: ImageKind): { w: number; h: number } | null {
  if (kind === "png") {
    if (b.length < 24 || ascii(b, 12, 4) !== "IHDR") return null;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return { w: dv.getUint32(16), h: dv.getUint32(20) };
  }
  if (kind === "webp") {
    if (b.length < 30) return null;
    const chunk = ascii(b, 12, 4);
    if (chunk === "VP8 ") {
      // frame tag (3 bytes) at 20, start code 9d 01 2a at 23, then 14-bit width and height
      if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
      return { w: (b[26] | (b[27] << 8)) & 0x3fff, h: (b[28] | (b[29] << 8)) & 0x3fff };
    }
    if (chunk === "VP8L") {
      if (b[20] !== 0x2f) return null;
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return { w: (bits & 0x3fff) + 1, h: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (chunk === "VP8X") {
      return { w: (b[24] | (b[25] << 8) | (b[26] << 16)) + 1, h: (b[27] | (b[28] << 8) | (b[29] << 16)) + 1 };
    }
    return null;
  }
  // JPEG: walk the segments to the first SOFn (not DHT C4, JPG C8, DAC CC).
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; }
    const len = (b[i + 2] << 8) | b[i + 3];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { w: (b[i + 7] << 8) | b[i + 8], h: (b[i + 5] << 8) | b[i + 6] };
    }
    if (m === 0xda || len < 2) return null;
    i += 2 + len;
  }
  return null;
}

/** The checks the server runs on every uploaded file. Square, within the role's size, of an allowed type, ≤ 150 KB. */
export function checkImage(b: Uint8Array, role: ImageRole): { ok: true; kind: ImageKind; w: number } | { ok: false; error: CheckError } {
  if (!b.length) return { ok: false, error: "empty" };
  if (b.length > MAX_BYTES) return { ok: false, error: "too_large" };
  const kind = sniff(b);
  const rule = RULES[role];
  if (!kind || !rule.kinds.includes(kind)) return { ok: false, error: "wrong_type" };
  const d = dimensions(b, kind);
  if (!d || d.w !== d.h || d.w < rule.min || d.w > rule.max) return { ok: false, error: "bad_size" };
  return { ok: true, kind, w: d.w };
}

export const EXT: Record<ImageKind, string> = { webp: "webp", jpeg: "jpg", png: "png" };
export const MIME: Record<ImageKind, string> = { webp: "image/webp", jpeg: "image/jpeg", png: "image/png" };
