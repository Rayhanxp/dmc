import type { ReactNode } from "react";

export type Tone = "ok" | "wn" | "er" | "nt" | "pr";

/** Status chip/badge. Colour is never the only signal: the text says the status. */
export function Chip({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`chip ${tone}`}>{children}</span>;
}
