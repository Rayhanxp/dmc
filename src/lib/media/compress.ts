// Browser side of photos and logos: open the picked file, cut the chosen square, resize, re-encode small.
// WebP where the browser can encode it (Android Chrome, desktop); JPEG where it cannot (Safari on iPhone/iPad returns
// PNG for a WebP request, so the result type is checked, never assumed). Logos also get a 128 px PNG for receipts
// (pdf-lib cannot embed WebP). The server checks every file again (src/lib/media/image-check.ts).
import { sniff } from "./image-check";

export const MAX_INPUT = 5 * 1024 * 1024;
export const TARGET_BYTES = 50 * 1024;
export const HARD_MAX = 150 * 1024;
export type MediaKind = "student" | "logo" | "avatar";
export const SIZES: Record<MediaKind, { main: number; second: number }> = {
  student: { main: 512, second: 96 }, avatar: { main: 512, second: 96 }, logo: { main: 256, second: 128 },
};

export type OpenError = "tooBig" | "unsupported" | "unreadable";
/** Size check first (before reading anything), then the real type from the first bytes, then decode (EXIF rotation applied). */
export async function openImage(file: File): Promise<{ ok: true; image: ImageBitmap } | { ok: false; error: OpenError }> {
  if (file.size > MAX_INPUT) return { ok: false, error: "tooBig" };
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (!sniff(head)) return { ok: false, error: "unsupported" };
  try {
    return { ok: true, image: await createImageBitmap(file, { imageOrientation: "from-image" }) };
  } catch {
    return { ok: false, error: "unreadable" };
  }
}

/** The square to keep, in source pixels: centre and side. A side larger than the picture leaves a margin (logos). */
export type Crop = { cx: number; cy: number; side: number };
export const coverCrop = (w: number, h: number): Crop => ({ cx: w / 2, cy: h / 2, side: Math.min(w, h) });
export const fitSide = (w: number, h: number) => Math.max(w, h);
/** Keep the square on the picture: along an axis where it fits, it may not leave the picture; where it is larger, it is centred. */
export function clampCrop(c: Crop, w: number, h: number): Crop {
  const ax = (v: number, d: number) => (c.side >= d ? d / 2 : Math.min(d - c.side / 2, Math.max(c.side / 2, v)));
  return { side: c.side, cx: ax(c.cx, w), cy: ax(c.cy, h) };
}

/** Draw the crop onto a square canvas. `fill`: white behind JPEG (no transparency); logos in WebP/PNG stay transparent. */
export function drawCrop(canvas: HTMLCanvasElement, img: CanvasImageSource & { width: number; height: number }, c: Crop, size: number, fill?: string) {
  canvas.width = size; canvas.height = size;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("no 2d context");
  g.clearRect(0, 0, size, size);
  if (fill) { g.fillStyle = fill; g.fillRect(0, 0, size, size); }
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
  const k = size / c.side;
  // the crop centre lands on the canvas centre
  g.drawImage(img, size / 2 - c.cx * k, size / 2 - c.cy * k, img.width * k, img.height * k);
}

const toBlob = (cv: HTMLCanvasElement, type: string, q?: number) =>
  new Promise<Blob | null>((res) => cv.toBlob(res, type, q));

/** Smallest good-enough file: lower the quality until it is under ~50 KB (never above 150 KB). WebP, else JPEG. */
async function encodeSmall(cv: HTMLCanvasElement): Promise<Blob | null> {
  let type = "image/webp";
  const probe = await toBlob(cv, type, 0.82);
  if (!probe || probe.type !== "image/webp") type = "image/jpeg";
  let best: Blob | null = null;
  for (const q of [0.82, 0.72, 0.62, 0.52, 0.42]) {
    const b = q === 0.82 && type === "image/webp" ? probe : await toBlob(cv, type, q);
    if (!b || b.type !== type) return null;
    best = b;
    if (b.size <= TARGET_BYTES) break;
  }
  return best && best.size <= HARD_MAX ? best : null;
}

export type Encoded = { main: Blob; second: Blob; preview: string };
/** The two files of one upload (see SIZES). Null when this device cannot encode the picture small enough. */
export async function encodeMedia(kind: MediaKind, img: ImageBitmap, crop: Crop): Promise<Encoded | null> {
  const { main: m, second: s } = SIZES[kind];
  const cv = document.createElement("canvas");
  // Photos get a white background (JPEG fallback has no transparency); logos keep transparency in WebP and PNG.
  const fill = kind === "logo" ? undefined : "#ffffff";
  drawCrop(cv, img, crop, m, fill);
  let main = await encodeSmall(cv);
  if (main && main.type === "image/jpeg" && kind === "logo") {
    drawCrop(cv, img, crop, m, "#ffffff"); // JPEG logo (Safari): white, not black, behind transparent parts
    main = await encodeSmall(cv);
  }
  if (!main) return null;
  const preview = cv.toDataURL("image/png");
  const cv2 = document.createElement("canvas");
  drawCrop(cv2, img, crop, s, fill);
  const second = kind === "logo" ? await toBlob(cv2, "image/png") : await encodeSmall(cv2);
  if (!second || second.size > HARD_MAX) return null;
  return { main, second, preview };
}

export const extOf = (b: Blob) => (b.type === "image/webp" ? "webp" : b.type === "image/png" ? "png" : "jpg");
