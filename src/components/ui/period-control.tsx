"use client";
import Link from "next/link";
import { useRef, type KeyboardEvent } from "react";
import { Icon } from "@/components/ui/icons";

export type PeriodOption = {
  value: string;
  label: string;
  /** A link keeps the period in the URL. */
  href?: string;
  /** No href: a button (e.g. "Custom" opens a dialog). */
  onSelect?: () => void;
  /** The button opens a dialog. */
  dialog?: boolean;
};

/**
 * Shared period control (6a): a segmented row with a clear selected state (filled, check mark, aria-current),
 * ≥ 44 px touch targets on phones, arrow keys / Home / End move between options, and the active date range
 * written out underneath. Used by the Super Admin Overview and Reports.
 */
export function PeriodControl({ label, options, value, range, rangeLabel }: {
  /** aria-label of the group, e.g. "Date range". */
  label: string;
  options: PeriodOption[];
  value: string;
  /** The active range as readable text, e.g. "1 Jan 2026 – 14 Dec 2026". */
  range: string;
  /** Screen-reader prefix for the range, e.g. "Showing". */
  rangeLabel: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const onKey = (e: KeyboardEvent) => {
    const keys = ["ArrowRight", "ArrowLeft", "Home", "End"];
    if (!keys.includes(e.key)) return;
    const els = Array.from(box.current?.querySelectorAll<HTMLElement>("a, button") ?? []);
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    e.preventDefault();
    const n = e.key === "Home" ? 0 : e.key === "End" ? els.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + els.length) % els.length;
    els[n]?.focus();
  };
  const body = (o: PeriodOption) => <>{o.value === value && <Icon name="check" aria-hidden />}<span>{o.label}</span></>;
  return (
    <div className="pc">
      <div ref={box} className="pc-seg" role="group" aria-label={label} onKeyDown={onKey}>
        {options.map((o) => {
          const on = o.value === value;
          return o.href ? (
            <Link key={o.value} href={o.href} className={on ? "on" : undefined} aria-current={on ? "true" : undefined}>{body(o)}</Link>
          ) : (
            <button key={o.value} type="button" className={on ? "on" : undefined} aria-current={on ? "true" : undefined}
              aria-haspopup={o.dialog ? "dialog" : undefined} onClick={o.onSelect}>{body(o)}</button>
          );
        })}
      </div>
      <p className="pc-range" aria-live="polite"><Icon name="calendar" aria-hidden /><span className="sr-only">{rangeLabel} </span>{range}</p>
    </div>
  );
}
