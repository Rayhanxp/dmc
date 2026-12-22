import { useTranslations } from "next-intl";
import { formatBDTFixed } from "@/lib/money";
import type { FinanceSummary } from "@/lib/finance-data";

/** The institution's money in lines, for the Super Admin's review panel (5.4). All figures from finance_summary (SQL).
 *  6h: the owner's net is not shown here (/payments lists every institution); it lives on the institution page. */

export function InstitutionMoney({ s, name }: { s: FinanceSummary; name: string }) {
  const t = useTranslations("finance.money");
  const line = (label: string, v: string, cls = "") => (
    <div className={`tr ${cls}`}><span className="hint-l">{label}</span><span className="tv num">{formatBDTFixed(v)}</span></div>
  );
  return (
    <div className="rv-if fe-money" role="group" aria-label={t("aria", { name })}>
      <div className="rv-k">{t("title")}</div>
      {line(t("available"), s.available)}
      {line(t("pending"), s.pending)}
      {line(t("cap"), s.cap)}
      <p className="hint">{t("note")}</p>
    </div>
  );
}
