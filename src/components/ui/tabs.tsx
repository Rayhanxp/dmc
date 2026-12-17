"use client";
import Link from "next/link";
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

export type TabItem = {
  value: string; label: ReactNode; count?: number | string; href?: string;
  /** Status colour for the count badge and a dot (6a). Always paired with the text label, never colour alone. */
  tone?: "ok" | "wn" | "er" | "pr" | "mu";
};

/**
 * Underline tabs (`variant="tabs"`) or a segmented control (`variant="seg"`).
 * With `href` on items they are links (URL keeps the state); otherwise buttons with arrow-key movement.
 * 6a: underline tabs are the shared page-tab style (Payments status, institution detail, Reports): larger text, a thick
 * underline + bold label for the selected tab, count badges (optionally toned), sideways scroll on phones.
 */
export function Tabs({ items, value, onChange, variant = "tabs", label, full }: {
  items: TabItem[]; value: string; onChange?: (v: string) => void; variant?: "tabs" | "seg"; label: string; full?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLElement>(null);
  // On a narrow screen the row scrolls sideways: keep the selected tab in view (only the row scrolls, never the page).
  useEffect(() => {
    const el = (bar.current ?? box.current) as HTMLElement | null;
    const on = el?.querySelector<HTMLElement>(".on");
    if (!el || !on || el.scrollWidth <= el.clientWidth) return;
    const l = on.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft, r = l + on.offsetWidth;
    if (l < el.scrollLeft) el.scrollLeft = Math.max(0, l - 16);
    else if (r > el.scrollLeft + el.clientWidth) el.scrollLeft = r - el.clientWidth + 16;
  }, [value]);
  const isLinks = items.every((i) => i.href);
  const onKey = (e: KeyboardEvent) => {
    if (isLinks || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
    const i = items.findIndex((x) => x.value === value);
    const n = items[(i + (e.key === "ArrowRight" ? 1 : -1) + items.length) % items.length];
    onChange?.(n.value);
    box.current?.querySelector<HTMLElement>(`[data-v="${CSS.escape(n.value)}"]`)?.focus();
  };
  const cls = variant === "seg" ? `seg ${full ? "full" : ""}` : "tabs";
  const inner = (i: TabItem) => <>
    {i.tone && <span className={`tdot ${i.tone}`} aria-hidden />}{i.label}
    {i.count !== undefined && <span className={`cnt${i.tone ? ` ${i.tone}` : ""}`}>{i.count}</span>}
  </>;
  if (isLinks) {
    return (
      <nav ref={bar} className={cls} aria-label={label}>
        {items.map((i) => <Link key={i.value} href={i.href!} className={i.value === value ? "on" : ""} aria-current={i.value === value ? "page" : undefined}>{inner(i)}</Link>)}
      </nav>
    );
  }
  return (
    <div ref={box} className={cls} role="tablist" aria-label={label} onKeyDown={onKey}>
      {items.map((i) => (
        <button key={i.value} type="button" role="tab" data-v={i.value} aria-selected={i.value === value} tabIndex={i.value === value ? 0 : -1}
          className={i.value === value ? "on" : ""} onClick={() => onChange?.(i.value)}>{inner(i)}</button>
      ))}
    </div>
  );
}
