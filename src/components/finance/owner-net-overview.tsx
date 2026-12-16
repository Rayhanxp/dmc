import Link from "next/link";
import { useTranslations } from "next-intl";
import { Icon } from "@/components/ui/icons";
import { formatBDTFixed } from "@/lib/money";

type Line = { received: string; hq: string; net: string };
const MINUS = "\u2212";

/**
 * Super Admin overview (5.4): what the owner has actually got from each institution, all time. Received = approved
 * remittance (reversed excluded); minus expenses paid by head office (voided excluded). All figures from SQL.
 */
export function OwnerNetOverview({ total, rows }: { total: Line; rows: (Line & { id: string; name: string; code: string })[] }) {
  const t = useTranslations("finance.ownerOverview");
  const neg = (v: string) => (v.startsWith("-") ? "neg" : "");
  return (
    <section className="cd fe-onet" aria-labelledby="fe-onet-h">
      <div className="hd"><div><h2 className="ch1" id="fe-onet-h">{t("title")}</h2><div className="sub">{t("sub")}</div></div></div>
      <div className="fe-onet-body">
        <dl className="fe-lines fe-onet-tot">
          <div><dt>{t("received")}</dt><dd className="num">{formatBDTFixed(total.received)}</dd></div>
          <div><dt>{t("hq")}</dt><dd className="num">{MINUS} {formatBDTFixed(total.hq)}</dd></div>
          <div className="tot"><dt>{t("net")}</dt><dd className={`num ${neg(total.net)}`}>{formatBDTFixed(total.net)}</dd></div>
        </dl>
        <div className="fe-onet-tbl">
          <table className="t">
            <caption className="sr-only">{t("caption")}</caption>
            <thead><tr><th scope="col">{t("colInst")}</th><th scope="col" className="r">{t("received")}</th><th scope="col" className="r">{t("hq")}</th><th scope="col" className="r">{t("net")}</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <th scope="row"><Link className="lnk" href={`/institutions/${r.id}?tab=expenses`}>{r.name}</Link> <span className="hint num">{r.code}</span></th>
                  <td className="r num nw">{formatBDTFixed(r.received)}</td>
                  <td className="r num nw">{formatBDTFixed(r.hq)}</td>
                  <td className={`r num nw ${neg(r.net)}`}><b>{formatBDTFixed(r.net)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <p className="hint fe-onet-note"><Icon name="info" aria-hidden /> {t("note")}</p>
    </section>
  );
}
