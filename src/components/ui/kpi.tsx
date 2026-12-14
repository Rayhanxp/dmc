import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import { formatBDT, formatBDTShort } from "@/lib/money";

export { Chip } from "./chip";

/** KPI card. Money values go through formatBDT (never float maths here: pass the NUMERIC string from SQL). */
/** `short`: on phones the card shows lakh shorthand (৳ 43.5L); the full figure stays for screen readers and wider screens. */
export function Kpi({ label, value, sub, icon, tone, money = true, short }: {
  label: string; value: number | string; sub?: ReactNode; icon?: IconName; tone?: "er" | "ok" | "wn" | "pr"; money?: boolean; short?: boolean;
}) {
  const shortOn = money && short;
  return (
    <div className={`cd kp ${tone ? `t-${tone}` : ""}`}>
      <div className="kl">{icon && <Icon name={icon} />}{label}</div>
      <div className={`kv num ${shortOn ? "has-short" : ""}`}>
        {shortOn ? <><span className="full">{formatBDT(value)}</span><span className="short" aria-hidden>{formatBDTShort(value)}</span></> : money ? formatBDT(value) : value}
      </div>
      {sub && <div className="ks">{sub}</div>}
    </div>
  );
}

export function KpiSkeleton() {
  return (
    <div className="cd kp" aria-hidden>
      <span className="sk" style={{ width: "50%", height: 14 }} />
      <span className="sk" style={{ width: "70%", height: 28 }} />
      <span className="sk" style={{ width: "40%", height: 12 }} />
    </div>
  );
}

export function BarList({ rows, color }: { rows: { name: string; value: number | string }[]; color: string }) {
  // Widths only (display); amounts are formatted from the original values.
  const tc = useTranslations("common");
  const nums = rows.map((r) => Number(r.value));
  const max = Math.max(1, ...nums);
  if (!nums.some((v) => v > 0)) return <p className="empty">{tc("noDataYet")}</p>;
  return (
    <div>{rows.map((r, i) => (
      <div key={r.name} className="hb"><span title={r.name}>{r.name}</span><div><i style={{ width: `${(nums[i] / max) * 100}%`, background: color }} /></div><b className="num">{formatBDT(r.value)}</b></div>
    ))}</div>
  );
}
