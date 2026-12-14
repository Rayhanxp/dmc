import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui/icons";
import { formatBDT } from "@/lib/money";

export function Kpi({ label, value, sub, icon, tone, money = true }: {
  label: string; value: number | string; sub?: ReactNode; icon?: IconName; tone?: "er" | "ok" | "wn" | "pr"; money?: boolean;
}) {
  const color = tone ? `var(--${tone})` : undefined;
  const box = tone === "wn" ? { borderColor: "var(--wn)" } : tone === "pr" ? { background: "var(--prs)", borderColor: "var(--pr)" } : undefined;
  return (
    <div className="cd kp" style={box}>
      <div className="kl" style={tone === "pr" ? { color: "var(--pr)" } : undefined}>{icon && <Icon name={icon} />}{label}</div>
      <div className="kv" style={{ color }}>{money ? formatBDT(value) : value}</div>
      {sub && <div className="ks" style={tone === "pr" ? { color: "var(--pr)" } : undefined}>{sub}</div>}
    </div>
  );
}

export function Chip({ tone, children }: { tone: "ok" | "wn" | "er" | "nt" | "pr"; children: ReactNode }) {
  return <span className={`chip ${tone}`}>{children}</span>;
}

export function BarList({ rows, color }: { rows: { name: string; value: number }[]; color: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.some((r) => r.value > 0)) return <p className="empty">এখনো কোনো তথ্য নেই</p>;
  return (
    <div>{rows.map((r) => (
      <div key={r.name} className="hb"><span title={r.name}>{r.name}</span><div><i style={{ width: `${(r.value / max) * 100}%`, background: color }} /></div><b>{formatBDT(r.value)}</b></div>
    ))}</div>
  );
}
