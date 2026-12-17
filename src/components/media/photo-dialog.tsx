"use client";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import type { MediaKind } from "@/lib/media/compress";
import type { ActionResult } from "@/i18n/msg";
import type { Picked } from "./photo-editor";
import { PhotoEditor } from "./lazy-editor";

const SECOND: Record<MediaKind, string> = { student: "thumb", avatar: "thumb", logo: "pdf" };

/** FormData for the media server actions: the target id (if any), the main image and its companion file. */
export async function mediaForm(kind: MediaKind, p: Picked, id?: string | null, single = false): Promise<FormData | null> {
  const { encodeMedia, extOf } = await import("@/lib/media/compress"); // loaded with the editor, not with the page
  const e = await encodeMedia(kind, p.image, p.crop);
  if (!e) return null;
  const fd = new FormData();
  if (id) fd.set("id", id);
  fd.set("main", e.main, `main.${extOf(e.main)}`);
  if (!single) fd.set(SECOND[kind], e.second, `${SECOND[kind]}.${extOf(e.second)}`); // the CMS logo is one file (033)
  return fd;
}

/**
 * The picture of a student, an institution (logo) or the signed-in user: shows it (or initials), and opens a dialog to
 * choose / take a new one, crop it and save it, or remove it. `upload` / `remove` are the server actions (media.ts).
 */
export function PhotoDialog({ kind, name, src, id, upload, remove, look, mark, platform = false }: {
  kind: MediaKind; name: string; src?: string | null; id?: string | null;
  /** 033: the CMS logo — edited like a logo, saved as ONE file, with its own titles. */ platform?: boolean;
  upload: (fd: FormData) => Promise<ActionResult>; remove: () => Promise<ActionResult>;
  /** photo: the big square in a page header (click it to change). button: a plain button next to a preview. */
  /** logo: the institution square in a page header (click it to change); `mark` is shown when there is no logo. */
  look: "photo" | "button" | "logo"; mark?: string;
}) {
  const t = useTranslations("media");
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<Picked | null>(null);
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const logo = kind === "logo";
  const tk = platform ? "platform" : kind; // which title / label / alt text

  const show = () => { setPick(null); setErr(null); setConfirm(false); setOpen(true); };
  const done = (r: ActionResult) => {
    if (r.error) { setErr(r.error); return; }
    if (r.ok) toast.show({ tone: "ok", title: r.ok });
    setOpen(false); router.refresh();
  };
  const save = async () => {
    if (!pick) return;
    setBusy("save"); setErr(null);
    try {
      const fd = await mediaForm(kind, pick, id, platform);
      if (!fd) { setErr(t("errors.encode")); return; }
      done(await upload(fd));
    } catch (e) { console.error(e); setErr(t("errors.failed")); }
    finally { setBusy(null); }
  };
  const drop = async () => {
    setBusy("remove"); setErr(null);
    try { done(await remove()); } catch (e) { console.error(e); setErr(t("errors.failed")); } finally { setBusy(null); }
  };

  const label = t(`open.${tk}`, { name });
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("") || "?";
  return (
    <>
      {look === "logo" ? (
        <button type="button" className={`ih-av pick ${src ? "has" : ""}`} onClick={show} aria-label={label} aria-haspopup="dialog">
          {src ? <img src={src} alt="" width={56} height={56} decoding="async" /> : <span aria-hidden>{mark}</span>}
          <span className="pick-badge" aria-hidden><Icon name="camera" /></span>
        </button>
      ) : look === "photo" ? (
        <button type="button" className={`sp-photo pick ${src ? "has" : ""}`} onClick={show} aria-label={label} aria-haspopup="dialog">
          {src ? <img src={src} alt="" width={92} height={92} decoding="async" /> : <span aria-hidden>{initials}</span>}
          <span className="pick-badge" aria-hidden><Icon name="camera" /></span>
        </button>
      ) : (
        <Button icon={src ? "edit" : "image"} onClick={show} aria-haspopup="dialog" aria-label={label}>
          {src ? t(logo ? "changeLogo" : "change") : t(logo ? "addLogo" : "add")}
        </Button>
      )}
      <Modal open={open} onClose={() => !busy && setOpen(false)} busy={!!busy} title={t(`title.${tk}`)} description={name}
        footer={confirm
          ? <><Button onClick={() => setConfirm(false)} disabled={!!busy}>{t("cancel")}</Button>
              <Button variant="danger" icon="trash" onClick={() => void drop()} loading={busy === "remove"}>{t(logo ? "removeLogo" : "remove")}</Button></>
          : <><Button onClick={() => setOpen(false)} disabled={!!busy}>{t("cancel")}</Button>
              <Button variant="primary" onClick={() => void save()} disabled={!pick || !!busy} loading={busy === "save"}>{t("save")}</Button></>}>
        <div className="stack16">
          {err && <Notice tone="er">{err}</Notice>}
          {confirm ? <Notice tone="wn">{t("removeConfirm")}</Notice> : <>
            {!pick && (
              <div className="pe-now">
                {src ? <img src={src} alt={t(`alt.${tk}`, { name })} width={96} height={96} className={logo ? "logo" : ""} /> : <span className="pe-none">{t("none")}</span>}
                {src && <Button variant="ghost" icon="trash" onClick={() => setConfirm(true)} disabled={!!busy}>{t(logo ? "removeLogo" : "remove")}</Button>}
              </div>
            )}
            <PhotoEditor kind={kind} onChange={setPick} disabled={!!busy} />
          </>}
        </div>
      </Modal>
    </>
  );
}
