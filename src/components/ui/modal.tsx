"use client";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button, IconButton, type ButtonVariant } from "./button";
import { Icon, type IconName } from "./icons";

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * Dialog: focus moves in and is trapped, Esc and the scrim close it (unless `busy`), focus returns to the opener,
 * page scroll is locked. On phones it becomes a bottom sheet (a full-screen sheet for `form`).
 */
export function Modal({ open, onClose, title, description, icon, tone, children, footer, wide, form, busy, initialFocus }: {
  open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; icon?: IconName; tone?: "ok" | "er" | "wn" | "pr";
  children?: ReactNode; footer?: ReactNode; wide?: boolean; busy?: boolean; initialFocus?: string;
  /** Long create/edit form: wide centered modal (two columns on desktop, ~90vh, scrolling body, footer always visible);
   *  full-screen sheet on phones. Lay the form out with `.fgrid` > `.fcol`. */
  form?: boolean;
}) {
  const tc = useTranslations("common");
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const box = ref.current!;
    const first = (initialFocus && box.querySelector<HTMLElement>(initialFocus)) || box.querySelector<HTMLElement>(".mb " + FOCUSABLE) || box.querySelector<HTMLElement>(".mf " + FOCUSABLE) || box;
    first.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyRef.current) { e.stopPropagation(); closeRef.current(); }
      if (e.key !== "Tab") return;
      const els = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
      if (!els.length) { e.preventDefault(); return; }
      const a = els[0], z = els[els.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prevOverflow; opener?.focus?.(); };
  }, [open, initialFocus]);

  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div ref={ref} className={`md ${wide ? "wide" : ""} ${form ? "form" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={description ? descId : undefined} tabIndex={-1}>
        <div className="mh">
          {icon && <div className={`mi ${tone ?? ""}`}><Icon name={icon} /></div>}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div id={titleId} className="t1">{title}</div>
            {description && <div id={descId} className="sub" style={{ marginTop: 4 }}>{description}</div>}
          </div>
          <IconButton icon="x" label={tc("close")} small onClick={onClose} disabled={busy} />
        </div>
        {children && <div className="mb">{children}</div>}
        {!children && <div style={{ height: 18 }} />}
        {footer && <div className="mf">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Confirm before a consequential action (approve, void, deactivate). `onConfirm` may be async;
 * the dialog stays open and shows a spinner until it settles, and shows the error if it throws/returns one.
 */
export function ConfirmDialog({ open, onClose, onConfirm, title, description, children, confirmLabel, cancelLabel, tone = "pr", icon, confirmVariant, confirmDisabled }: {
  open: boolean; onClose: () => void; onConfirm: () => Promise<string | void> | string | void;
  title: ReactNode; description?: ReactNode; children?: ReactNode; confirmLabel: string; cancelLabel?: string;
  tone?: "ok" | "er" | "wn" | "pr"; icon?: IconName; confirmVariant?: ButtonVariant;
  /** Keeps the confirm button disabled until the form inside is complete (e.g. a typed confirmation). */
  confirmDisabled?: boolean;
}) {
  const tc = useTranslations("common");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) setErr(null); }, [open]);
  const run = useCallback(async () => {
    setBusy(true); setErr(null);
    try {
      const r = await onConfirm();
      if (typeof r === "string" && r) setErr(r); else onClose();
    } catch (e) {
      // A thrown error is technical (network, bug), not a translated message: log it, show generic text.
      // Expected failures come back from onConfirm as a translated string instead.
      console.error(e);
      setErr(tc("genericError"));
    }
    finally { setBusy(false); }
  }, [onConfirm, onClose, tc]);
  const variant = confirmVariant ?? (tone === "er" ? "danger-solid" : tone === "ok" ? "success" : "primary");
  return (
    <Modal open={open} onClose={onClose} title={title} description={description} tone={tone} busy={busy}
      icon={icon ?? (tone === "er" ? "warn" : tone === "ok" ? "ok" : tone === "wn" ? "warn" : "info")}
      initialFocus=".mf .bt:first-child"
      footer={<><Button onClick={onClose} disabled={busy}>{cancelLabel ?? tc("cancel")}</Button><Button variant={variant} loading={busy} disabled={confirmDisabled} onClick={run}>{confirmLabel}</Button></>}>
      {(children || err) ? <>{children}{err && <div className="msg er" role="alert"><Icon name="alert" /><div className="grow">{err}</div></div>}</> : null}
    </Modal>
  );
}
