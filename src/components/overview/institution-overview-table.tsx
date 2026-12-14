"use client";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { Avatar } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Menu } from "@/components/ui/menu";
import { DataTable, ListRow } from "@/components/ui/table";
import { compareMoney, formatBDTFixed } from "@/lib/money";

export type OverviewRow = {
  id: string; name: string; /** English name: avatar initials stay Latin, as in the design. */ nameEn: string; code: string; active: boolean; students: number;
  collections: string; expenses: string; outstanding: string; approved: string; pending: string;
};
const STATUSES = ["all", "active", "inactive"] as const;
type Status = (typeof STATUSES)[number];

/**
 * Institution overview: filter by name/code and status. Totals (tfoot) come from the server for all institutions
 * and are shown only when nothing is filtered out, so a total never disagrees with the rows above it.
 */
export function InstitutionOverviewTable({ rows, totals, rangeText }: {
  rows: OverviewRow[]; rangeText: string;
  totals: { students: number; collections: string; expenses: string; outstanding: string; approved: string };
}) {
  const t = useTranslations("overview.table");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<Status>("all");
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => (status === "all" || (status === "active") === r.active)
      && (!needle || r.name.toLowerCase().includes(needle) || r.code.toLowerCase().includes(needle)));
  }, [rows, q, status]);
  const filtered = shown.length !== rows.length;
  const statusLabel = { all: t("statusAll"), active: t("statusActive"), inactive: t("statusInactive") };
  const inRange = t("inRange", { range: rangeText });

  return (
    <section className="cd clip">
      <div className="hd" style={{ paddingBottom: 14 }}>
        <div><div className="ch1">{t("title")}</div><div className="sub">{t("sub")}</div></div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <label className="srch" style={{ width: 220 }}>
            <Icon name="search" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("filter")} aria-label={t("filterAria")} />
          </label>
          <Menu triggerClass="bt" triggerLabel={t("statusAria", { status: statusLabel[status] })}
            trigger={<><Icon name="filter" />{status === "all" ? t("status") : statusLabel[status]}</>}>
            {STATUSES.map((s) => (
              <button key={s} type="button" role="menuitemradio" aria-checked={status === s} onClick={() => setStatus(s)}>
                <span style={{ flex: 1 }}>{statusLabel[s]}</span>{status === s && <Icon name="check" />}
              </button>
            ))}
          </Menu>
        </div>
      </div>
      <DataTable caption={t("title")} rows={shown} rowKey={(r) => r.id}
        state={rows.length > 0 && shown.length === 0 ? { kind: "empty", icon: "search", title: t("noMatch") } : undefined}
        columns={[
          { key: "n", header: t("institution"), rowHeader: true, width: "28%", cell: (r) => (
            <Link href={`/institutions/${r.id}`} className="nm"><Avatar name={r.nameEn} /><span><b>{r.name}</b><small>{r.code}{!r.active && <> · {t("statusInactive")}</>}</small></span></Link>) },
          { key: "s", header: t("students"), align: "right", width: "10%", cell: (r) => r.students.toLocaleString("en-IN") },
          { key: "c", header: <span title={inRange}>{t("collections")}</span>, align: "right", width: "16%", cell: (r) => formatBDTFixed(r.collections) },
          { key: "e", header: <span title={inRange}>{t("expenses")}</span>, align: "right", width: "15%", cell: (r) => formatBDTFixed(r.expenses) },
          { key: "d", header: <span title={t("duesTip")}>{t("dues")}</span>, align: "right", width: "15%", cell: (r) => formatBDTFixed(r.outstanding) },
          { key: "p", header: <span title={t("paidTip", { range: rangeText })}>{t("paid")}</span>, align: "right", width: "16%", cell: (r) => (
            <>{formatBDTFixed(r.approved)}{compareMoney(r.pending, 0) > 0 && <span className="pn">{t("pendingInline", { amount: formatBDTFixed(r.pending) })}</span>}</>) },
        ]}
        footer={filtered ? undefined : [t("total", { n: String(rows.length) }), totals.students.toLocaleString("en-IN"), formatBDTFixed(totals.collections),
          formatBDTFixed(totals.expenses), formatBDTFixed(totals.outstanding), formatBDTFixed(totals.approved)]}
        mobile={(r) => <Link href={`/institutions/${r.id}`}><ListRow lead={<Avatar name={r.nameEn} />} title={r.name}
          meta={<>{r.code} · {t("duesShort")} <span className="nw">{formatBDTFixed(r.outstanding)}</span></>} end={formatBDTFixed(r.collections)} /></Link>} />
    </section>
  );
}
