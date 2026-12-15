import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import { compareMoney, formatBDTFixed, formatBDTShort, moneyToChartNumber } from "@/lib/money";

export { Chip } from "./chip";

/** KPI card. Money values go through formatBDTFixed (two decimals everywhere) (never float maths here: pass the NUMERIC string from SQL). */
/**
 * `short`: on phones the card shows lakh shorthand (৳ 43.5L) as a tap target (<details>, no JS): one tap shows the exact
 * figure under it. Wider screens show only the exact figure. Screen readers always hear the exact figure.
 */
export function Kpi({ label, value, sub, icon, tone, money = true, short }: {
  label: string; value: number | string; sub?: ReactNode; icon?: IconName; tone?: "er" | "ok" | "wn" | "pr"; money?: boolean; short?: boolean;
}) {
  // Below one lakh the exact figure fits a phone card, so it shows as is (no shorthand, nothing to tap).
  const shortOn = money && short && (compareMoney(value, 100000) >= 0 || compareMoney(value, -100000) <= 0);
  return (
    <div className={`cd kp ${tone ? `t-${tone}` : ""}`}>
      <div className="kl">{icon && <Icon name={icon} />}{label}</div>
      <div className={`kv num ${shortOn ? "has-short" : ""}`}>
        {shortOn ? <>
          <span className="full">{formatBDTFixed(value)}</span>
          <details className="kx">
            <summary title={formatBDTFixed(value)}><span aria-hidden>{formatBDTShort(value)}</span><span className="sr-only">{formatBDTFixed(value)}</span></summary>
            <span className="kx-full" aria-hidden>{formatBDTFixed(value)}</span>
          </details>
        </> : money ? formatBDTFixed(value) : value}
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

export function BarList({ rows, color, empty }: { rows: { name: string; value: number | string }[]; color: string; empty?: string }) {
  // Widths only (display); amounts are formatted from the original exact values.
  const tc = useTranslations("common");
  const nums = rows.map((r) => moneyToChartNumber(r.value));
  const max = Math.max(1, ...nums);
  if (!nums.some((v) => v > 0)) return <p className="empty">{empty ?? tc("noDataYet")}</p>;
  return (
    <div>{rows.map((r, i) => (
      <div key={i} className="hb"><span title={r.name}>{r.name}</span><div><i style={{ width: `${(nums[i] / max) * 100}%`, background: color }} /></div><b className="num">{formatBDTFixed(r.value)}</b></div>
    ))}</div>
  );
}
