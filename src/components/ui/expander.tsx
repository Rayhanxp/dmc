import type { ReactNode } from "react";
import { Icon } from "./icons";

/**
 * 6h: "বিস্তারিত / Details" expander. A native <details>, so it works without JS and in server components; collapsed
 * by default. Use it for everything that is not one of the page's 3-4 key numbers.
 */
export function Expander({ summary, children, open, className = "" }: { summary: ReactNode; children: ReactNode; open?: boolean; className?: string }) {
  return (
    <details className={`xp ${className}`} open={open}>
      <summary><span>{summary}</span><Icon name="chevdown" /></summary>
      <div className="xp-b">{children}</div>
    </details>
  );
}

/** One "label … amount" line inside an expander; `op` is a leading +, − or = (not text). */
export function XLine({ label, value, op, total }: { label: ReactNode; value: ReactNode; op?: string; total?: boolean }) {
  return (
    <div className={`xl ${total ? "tot" : ""}`}>
      <span className="xl-l">{op && <span className="xl-op" aria-hidden>{op}</span>}{label}</span>
      <span className="num xl-v">{value}</span>
    </div>
  );
}
