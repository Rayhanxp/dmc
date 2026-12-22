"use client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * Dropdown menu. Opens on click/Enter/Space/ArrowDown, arrow keys move between items, Esc and an outside click close it,
 * focus returns to the trigger. Items are any elements with role="menuitem" (or menuitemradio).
 */
export function Menu({ trigger, triggerClass, triggerLabel, children, align = "right", header }: {
  trigger: ReactNode; triggerClass?: string; triggerLabel: string; children: ReactNode | ((close: () => void) => ReactNode);
  align?: "left" | "right"; header?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const id = useId();
  const items = () => Array.from(wrap.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []);
  const close = (focus = true) => { setOpen(false); if (focus) btn.current?.focus(); };

  useEffect(() => {
    if (!open) return;
    items()[0]?.focus();
    const onDown = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) return;
    const els = items();
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); els[(i + 1) % els.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); els[(i - 1 + els.length) % els.length]?.focus(); }
    else if (e.key === "Home") { e.preventDefault(); els[0]?.focus(); }
    else if (e.key === "End") { e.preventDefault(); els[els.length - 1]?.focus(); }
    else if (e.key === "Tab") setOpen(false);
  };

  return (
    <div className="menu-w" ref={wrap} onKeyDown={onKey}>
      <button ref={btn} type="button" className={triggerClass} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={triggerLabel}
        onClick={() => setOpen((o) => !o)} onKeyDown={(e) => { if (e.key === "ArrowDown" && !open) { e.preventDefault(); setOpen(true); } }}>
        {trigger}
      </button>
      {open && (
        <div id={id} className={`menu ${align === "left" ? "left" : ""}`} role="menu" aria-label={triggerLabel}
          onClick={(e) => {
            // A submit button (Logout) must keep its <form> in the page until the browser has sent it: closing the menu
            // here unmounted the form first and the browser dropped the submission ("form is not connected").
            const el = (e.target as HTMLElement).closest('[role="menuitem"]');
            if (el && !(el instanceof HTMLButtonElement && el.type === "submit")) setOpen(false);
          }}>
          {header && <div className="mi-h">{header}</div>}
          {typeof children === "function" ? children(() => close()) : children}
        </div>
      )}
    </div>
  );
}
