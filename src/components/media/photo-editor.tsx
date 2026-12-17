"use client";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/feedback";
import { clampCrop, coverCrop, drawCrop, encodeMedia, fitSide, openImage, type Crop, type MediaKind, type OpenError } from "@/lib/media/compress";

export type Picked = { image: ImageBitmap; crop: Crop };
const VIEW = 240; // CSS px of the square viewport (fits a 390 px phone with the dialog padding)

/**
 * Choose a picture (file or camera), then move and zoom it inside a square. The square IS the preview of what is
 * saved. The parent encodes on save (encodeMedia). Keyboard: arrow keys move, +/- zoom; the slider is a labelled range.
 */
export function PhotoEditor({ kind, onChange, disabled }: { kind: MediaKind; onChange: (p: Picked | null) => void; disabled?: boolean }) {
  const t = useTranslations("media");
  const [pick, setPick] = useState<Picked | null>(null);
  const [err, setErr] = useState<OpenError | null>(null);
  const [kb, setKb] = useState<number | null>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null), camRef = useRef<HTMLInputElement>(null);
  const drag = useRef<{ x: number; y: number; c: Crop } | null>(null);
  const zoomId = useId();

  const update = (p: Picked | null) => { setPick(p); onChange(p); };
  const choose = async (file: File | undefined) => {
    if (!file) return;
    setErr(null);
    const r = await openImage(file);
    if (!r.ok) { setErr(r.error); return; }
    pick?.image.close();
    update({ image: r.image, crop: coverCrop(r.image.width, r.image.height) });
  };

  // draw the viewport (device pixels for a sharp preview)
  useEffect(() => {
    if (!pick || !cv.current) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    drawCrop(cv.current, pick.image, pick.crop, Math.round(VIEW * dpr), kind === "logo" ? undefined : "#ffffff");
  }, [pick, kind]);
  // what it will weigh, after the user stops moving it
  useEffect(() => {
    if (!pick) { setKb(null); return; }
    const id = setTimeout(async () => {
      const e = await encodeMedia(kind, pick.image, pick.crop);
      setKb(e ? Math.max(1, Math.round(e.main.size / 1024)) : null);
    }, 400);
    return () => clearTimeout(id);
  }, [pick, kind]);

  const w = pick?.image.width ?? 1, h = pick?.image.height ?? 1;
  const minSide = Math.max(32, Math.min(w, h) / 4), maxSide = kind === "logo" ? fitSide(w, h) : Math.min(w, h);
  // slider 0..100: 0 = widest (cover, or the whole logo), 100 = closest
  const zoomOf = (side: number) => (maxSide <= minSide ? 0 : Math.round((Math.log(maxSide / side) / Math.log(maxSide / minSide)) * 100));
  const sideOf = (z: number) => maxSide / Math.pow(maxSide / minSide, z / 100);
  const setCrop = (c: Crop) => pick && update({ ...pick, crop: clampCrop(c, w, h) });

  const onDown = (e: React.PointerEvent) => {
    if (!pick || disabled) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, c: pick.crop };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !pick) return;
    const k = d.c.side / VIEW;
    setCrop({ ...d.c, cx: d.c.cx - (e.clientX - d.x) * k, cy: d.c.cy - (e.clientY - d.y) * k });
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (!pick) return;
    const step = pick.crop.side / 20, c = pick.crop;
    const moves: Record<string, Crop> = {
      ArrowLeft: { ...c, cx: c.cx - step }, ArrowRight: { ...c, cx: c.cx + step }, ArrowUp: { ...c, cy: c.cy - step }, ArrowDown: { ...c, cy: c.cy + step },
      "+": { ...c, side: Math.max(minSide, c.side / 1.1) }, "-": { ...c, side: Math.min(maxSide, c.side * 1.1) },
    };
    if (moves[e.key]) { e.preventDefault(); setCrop(moves[e.key]); }
  };

  return (
    <div className="pe stack12">
      <div className="pe-pick">
        <Button icon="image" onClick={() => fileRef.current?.click()} disabled={disabled}>{t("choose")}</Button>
        <Button icon="camera" onClick={() => camRef.current?.click()} disabled={disabled}>{t("camera")}</Button>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} />
        <input ref={camRef} type="file" accept="image/jpeg,image/png,image/webp" capture={kind === "avatar" ? "user" : "environment"} hidden
          onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      {err && <Notice tone="er">{t(`errors.${err}`)}</Notice>}
      {!pick && <p className="sub">{t("rules")}</p>}
      {pick && (
        <>
          <div className={`pe-view ${kind === "logo" ? "chk" : ""}`} style={{ width: VIEW, height: VIEW }}>
            <canvas ref={cv} style={{ width: VIEW, height: VIEW }} tabIndex={0} aria-label={t("dragHint")}
              onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onKeyDown={onKey} />
            {kind !== "logo" && <span className="pe-ring" aria-hidden />}
          </div>
          <p className="sub">{t("dragHint")}</p>
          <div className="pe-zoom">
            <label htmlFor={zoomId}>{t("zoom")}</label>
            <input id={zoomId} type="range" min={0} max={100} value={zoomOf(pick.crop.side)} disabled={disabled}
              onChange={(e) => setCrop({ ...pick.crop, side: sideOf(Number(e.target.value)) })} />
            {kind === "logo" && <Button size="sm" onClick={() => setCrop({ cx: w / 2, cy: h / 2, side: fitSide(w, h) })} disabled={disabled}>{t("fit")}</Button>}
          </div>
          {kb !== null && <p className="sub num" aria-live="polite">{t("size", { kb: String(kb) })}</p>}
        </>
      )}
    </div>
  );
}
