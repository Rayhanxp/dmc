import Link from "next/link";
import { useTranslations } from "next-intl";
import { Chip } from "@/components/ui/chip";
import { Avatar, PageHeader } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Pagination } from "@/components/ui/pagination";
import { DataTable, ListRow } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import type { Locale } from "@/i18n/config";
import { formatDate, formatTime, institutionName } from "@/i18n/format";
import type { AdminList, AdminListRow } from "@/lib/sa-data";
import { ADMIN_PAGE, adminQuery, type AdminParams } from "@/lib/sa-params";
import { AdminRowActions, InviteAdminCard } from "./admin-actions";

const BASE = "/admins";

/** "Today 14:20" · "Yesterday" · "12 Dec 2026" · "Never" (Asia/Dhaka days). */
function lastSeen(iso: string | null, today: string, locale: Locale, t: (k: "never" | "today" | "yesterday", v?: Record<string, string>) => string) {
  if (!iso) return t("never");
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date(iso));
  const y = new Date(Date.parse(`${today}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  if (day === today) return t("today", { time: formatTime(iso, locale) });
  if (day === y) return t("yesterday");
  return formatDate(iso, locale);
}

/**
 * Admin management (6b): who can sign in. Invite (one-time link, or Supabase's email), new / reset link, deactivate and
 * reactivate; every change is audited. Passwords are never shown or stored. Moving an admin to another institution is
 * not offered (decision pending). One call for rows + tab counts (admin_list), one for the institutions.
 */
export function AdminsView({ d, p, meId, today, locale, emailMode }: {
  d: AdminList; p: AdminParams; meId: string; today: string; locale: Locale; emailMode: "link" | "smtp";
}) {
  const t = useTranslations("adminMgmt");
  const href = (over: Parameters<typeof adminQuery>[1]) => {
    const q = new URLSearchParams(adminQuery(p, { page: undefined, ...over }));
    return q.size ? `${BASE}?${q}` : BASE;
  };
  const pageCount = Math.max(1, Math.ceil(d.total / ADMIN_PAGE));
  const seen = (r: AdminListRow) => lastSeen(r.lastSignInAt, today, locale, (k, v) => t(`seen.${k}`, v));
  const status = (r: AdminListRow) => (
    <div>
      <Chip tone={r.status === "active" ? "ok" : r.status === "invited" ? "wn" : "nt"}>{t(`status.${r.status}`)}</Chip>
      {r.status === "inactive" && r.reason && <div className="hint am-reason">{r.reason}</div>}
    </div>
  );
  const inst = (r: AdminListRow) => (r.role === "super_admin" ? t("allInstitutions")
    : r.institution ? <span title={institutionName(r.institution, locale)} className="mono nw">{r.institution.code}</span> : "—");
  const actions = (r: AdminListRow) => (r.id === meId ? <span className="hint nw">{t("you")}</span>
    : <AdminRowActions a={{ id: r.id, name: r.name, status: r.status, role: r.role }} />);
  const who = (r: AdminListRow) => (
    <div className="st-who"><Avatar name={r.name} src={r.avatar} /><div><b>{r.name}</b><div className="hint"><span className="mono am-id">{r.loginId ?? "—"}</span>{r.email && <span className="am-em">{r.email}</span>}</div></div></div>);

  return (
    <>
      <PageHeader title={t("title")} sub={t("sub")}
        actions={<a className="bt p" href="#invite"><Icon name="adduser" /><span>{t("inviteButton")}</span></a>} />
      <div className="am-grid">
        <div className="am-main">
          <Tabs label={t("tabsAria")} value={p.tab} items={[
            { value: "all", label: t("tab.all"), count: d.counts.all, href: href({ tab: undefined }) },
            { value: "institution", label: t("tab.institution"), count: d.counts.institution, href: href({ tab: "institution" }) },
            { value: "super", label: t("tab.super"), count: d.counts.super, href: href({ tab: "super" }), tone: "pr" },
            { value: "inactive", label: t("tab.inactive"), count: d.counts.inactive, href: href({ tab: "inactive" }), tone: "mu" },
          ]} />
          <form method="get" action={BASE} className="am-search" role="search" aria-label={t("searchAria")}>
            {p.tab !== "all" && <input type="hidden" name="tab" value={p.tab} />}
            <label className="fl grow"><span className="sr-only">{t("search")}</span>
              <input className="in" type="search" name="q" defaultValue={p.q ?? ""} placeholder={t("searchPh")} maxLength={60} autoComplete="off" />
            </label>
            <button type="submit" className="bt"><Icon name="search" />{t("searchButton")}</button>
            {p.q && <Link className="bt g" href={href({ q: undefined })}>{t("clear")}</Link>}
          </form>
          <section className="cd clip" aria-label={t("title")}>
            <DataTable caption={t("title")} rows={d.rows} rowKey={(r) => r.id}
              state={d.rows.length === 0 ? (p.q
                ? { kind: "empty", icon: "search", title: t("noMatch") }
                : { kind: "empty", icon: "users", title: t("empty") }) : undefined}
              columns={[
                { key: "p", header: t("col.person"), rowHeader: true, cell: who },
                { key: "r", header: t("col.roleInstitution"), cell: (r) => (<div>
                  {r.role === "super_admin" ? <Chip tone="pr">{t("role.super")}</Chip> : <span className="nw">{t("role.institution")}</span>}
                  <div className="hint">{inst(r)}</div></div>) },
                { key: "s", header: t("col.status"), cell: status },
                { key: "l", header: t("col.lastSignIn"), cell: (r) => <span className="nw">{seen(r)}</span> },
                { key: "a", header: <span className="sr-only">{t("col.actions")}</span>, align: "right", cell: actions },
              ]}
              mobile={(r) => (
                <ListRow lead={<Avatar name={r.name} size="lg" src={r.avatar} />} title={r.name}
                  meta={<><span className="mono am-id">{r.loginId ?? "—"}</span>{r.email && <span className="am-em">{r.email}</span>}<div className="hint">{r.role === "super_admin" ? t("role.super") : `${t("role.institution")} · ${r.institution?.code ?? "—"}`} · {seen(r)}</div>
                    <div className="am-m-acts">{status(r)}{actions(r)}</div></>} />
              )} />
            <Pagination page={p.page} pageCount={pageCount} total={d.total} basePath={BASE} params={adminQuery(p)} />
          </section>
        </div>
        <aside className="am-side">
          <InviteAdminCard emailMode={emailMode}
            institutions={d.institutions.map((i) => ({ id: i.id, label: `${institutionName(i, locale)} (${i.code})` }))} />
          <section className="cd am-rules" aria-labelledby="am-rules-t">
            <div className="ch1" id="am-rules-t"><Icon name="shield" />{t("rules.title")}</div>
            <ul>
              <li>{t("rules.lastSuper")}</li>
              <li>{t("rules.self")}</li>
              <li>{t("rules.audit")}</li>
              <li>{t("rules.noPassword")}</li>
            </ul>
          </section>
        </aside>
      </div>
    </>
  );
}
