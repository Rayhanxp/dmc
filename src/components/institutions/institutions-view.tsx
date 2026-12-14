import Link from "next/link";
import { useTranslations } from "next-intl";
import { AddInstitution } from "@/components/institutions/add-institution";
import type { InstitutionFormResult } from "@/actions/institutions";
import { Avatar, EmptyState, PageHeader } from "@/components/ui/feedback";
import { Chip } from "@/components/ui/chip";
import { Icon } from "@/components/ui/icons";
import { Menu } from "@/components/ui/menu";
import { Pagination } from "@/components/ui/pagination";
import { DataTable, ListRow } from "@/components/ui/table";
import type { InstitutionRow } from "@/lib/institution-data";
import { compareMoney, formatBDTFixed } from "@/lib/money";
import { institutionName } from "@/i18n/format";
import type { Locale } from "@/i18n/config";

export const SORTS = ["collections", "dues", "students", "name"] as const;
export type Sort = (typeof SORTS)[number];
export const STATUSES = ["all", "active", "inactive"] as const;
export type StatusFilter = (typeof STATUSES)[number];
const PAGE = 10;

export type InstitutionsQuery = { q: string; status: StatusFilter; sort: Sort; page: number };

/** Reads ?q=&status=&sort=&page= ; anything unknown falls back to the default. */
export function parseInstitutionsQuery(sp: Record<string, string | undefined>): InstitutionsQuery {
  const status = (STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as StatusFilter) : "all";
  const sort = (SORTS as readonly string[]).includes(sp.sort ?? "") ? (sp.sort as Sort) : "collections";
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);
  return { q: (sp.q ?? "").slice(0, 100), status, sort, page };
}

/**
 * Institutions list (design/SA-Institutions.dc.html). "Collections" = this calendar year (Asia/Dhaka, 1 Jan → today);
 * "Dues" = everything unpaid as of today, whatever the period. Pure view: the page loads, dev previews pass samples.
 */
export function InstitutionsView({ rows, admins, locale, year, query, showAdd, addPreview }: {
  rows: InstitutionRow[]; admins: Record<string, string[]>; locale: Locale; year: number; query: InstitutionsQuery; showAdd?: boolean;
  addPreview?: InstitutionFormResult;
}) {
  const t = useTranslations("institutions");
  const name = (r: InstitutionRow) => institutionName(r, locale);
  const needle = query.q.trim().toLowerCase();
  const filtered = rows.filter((r) => (query.status === "all" || r.status === query.status) && (!needle
    || [r.name, r.name_bn ?? "", r.code, ...(admins[r.id] ?? [])].some((s) => s.toLowerCase().includes(needle))));
  const sorted = [...filtered].sort((a, b) =>
    query.sort === "collections" ? compareMoney(b.collections, a.collections) || name(a).localeCompare(name(b))
    : query.sort === "dues" ? compareMoney(b.outstanding, a.outstanding) || name(a).localeCompare(name(b))
    : query.sort === "students" ? b.studentsTotal - a.studentsTotal || name(a).localeCompare(name(b))
    : name(a).localeCompare(name(b), locale === "bn" ? "bn" : "en"));
  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE));
  const page = Math.min(query.page, pageCount);
  const shown = sorted.slice((page - 1) * PAGE, page * PAGE);
  const active = rows.filter((r) => r.status === "active").length;

  const href = (patch: Partial<Record<"q" | "status" | "sort", string>>) => {
    const p = new URLSearchParams();
    const next = { q: query.q, status: query.status, sort: query.sort, ...patch };
    if (next.q) p.set("q", next.q);
    if (next.status !== "all") p.set("status", next.status);
    if (next.sort !== "collections") p.set("sort", next.sort);
    const s = p.toString();
    return s ? `/institutions?${s}` : "/institutions";
  };
  const statusLabel = { all: t("statusAll"), active: t("statusActive"), inactive: t("statusInactive") };
  const sortLabel = { collections: t("sortCollections"), dues: t("sortDues"), students: t("sortStudents"), name: t("sortName") };
  const colTitle = t("colCollections", { year: String(year) });

  return (
    <>
      <PageHeader title={t("title")} sub={t("sub", { n: String(rows.length), count: rows.length, active: String(active) })}
        actions={<AddInstitution initialOpen={showAdd} previewState={addPreview} />} />

      {rows.length === 0 ? (
        <div className="cd"><EmptyState icon="building" title={t("emptyTitle")} hint={t("emptyHint")} /></div>
      ) : (
        <section className="cd clip">
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, padding: "14px 16px", borderBottom: "1px solid var(--bd)", alignItems: "center" }}>
            <form action="/institutions" method="get" role="search" style={{ display: "contents" }}>
              {query.status !== "all" && <input type="hidden" name="status" value={query.status} />}
              {query.sort !== "collections" && <input type="hidden" name="sort" value={query.sort} />}
              <label className="srch"><Icon name="search" />
                <input name="q" defaultValue={query.q} placeholder={t("search")} aria-label={t("searchAria")} enterKeyHint="search" />
              </label>
            </form>
            <Menu triggerClass="bt" align="left" triggerLabel={t("statusAria", { status: statusLabel[query.status] })}
              trigger={<><Icon name="filter" />{t("statusBtn", { status: statusLabel[query.status] })}</>}>
              {STATUSES.map((s) => <Link key={s} role="menuitemradio" aria-checked={query.status === s} href={href({ status: s })}>
                <span style={{ flex: 1 }}>{statusLabel[s]}</span>{query.status === s && <Icon name="check" />}</Link>)}
            </Menu>
            <Menu triggerClass="bt" align="left" triggerLabel={t("sortAria", { sort: sortLabel[query.sort] })}
              trigger={<>{t("sortBtn", { sort: sortLabel[query.sort] })}<Icon name="chevdown" /></>}>
              {SORTS.map((s) => <Link key={s} role="menuitemradio" aria-checked={query.sort === s} href={href({ sort: s })}>
                <span style={{ flex: 1 }}>{sortLabel[s]}</span>{query.sort === s && <Icon name="check" />}</Link>)}
            </Menu>
            <div style={{ flex: 1 }} />
            <span className="hint">{sorted.length === 0 ? t("showingNone")
              : t("showing", { from: String((page - 1) * PAGE + 1), to: String((page - 1) * PAGE + shown.length), total: String(sorted.length) })}</span>
          </div>

          <DataTable caption={t("title")} rows={shown} rowKey={(r) => r.id}
            state={sorted.length === 0 ? { kind: "empty", icon: "search", title: t("noMatch"),
              action: <Link className="bt" href="/institutions">{t("clearFilters")}</Link> } : undefined}
            columns={[
              { key: "n", header: t("colInstitution"), rowHeader: true, width: "27%", cell: (r) => (
                <Link href={`/institutions/${r.id}`} className="nm"><Avatar name={r.name} />
                  <span style={{ minWidth: 0 }}><b>{name(r)}</b><small className="ell" title={r.address ?? undefined}>{r.code}{r.address ? ` · ${r.address}` : ""}</small></span></Link>) },
              { key: "a", header: t("colAdmin"), width: "18%", cell: (r) => (admins[r.id]?.length
                ? admins[r.id].join(", ") : <span className="hint">{t("noAdmin")}</span>) },
              { key: "s", header: t("colStudents"), align: "right", width: "9%", cell: (r) => r.studentsTotal.toLocaleString("en-IN") },
              { key: "c", header: <span title={t("colCollectionsTip", { year: String(year) })}>{colTitle}</span>, align: "right", width: "14%", cell: (r) => formatBDTFixed(r.collections) },
              { key: "d", header: <span title={t("colDuesTip")}>{t("colDues")}</span>, align: "right", width: "13%", cell: (r) => formatBDTFixed(r.outstanding) },
              { key: "st", header: t("colStatus"), width: "12%", cell: (r) => r.status === "active" ? <Chip tone="ok">{t("statusActive")}</Chip> : <Chip tone="nt">{t("statusInactive")}</Chip> },
              { key: "x", header: <span className="sr-only">{t("colActions")}</span>, align: "right", width: "7%", cell: (r) => (
                <Menu triggerClass="ib s" triggerLabel={t("rowActions", { name: name(r) })} trigger={<Icon name="more" />}>
                  <Link role="menuitem" href={`/institutions/${r.id}`}><Icon name="building" />{t("open")}</Link>
                  <Link role="menuitem" href={`/institutions/${r.id}#admins`}><Icon name="users" />{t("manageAdmins")}</Link>
                </Menu>) },
            ]}
            mobile={(r) => <Link href={`/institutions/${r.id}`}><ListRow lead={<Avatar name={r.name} />} title={name(r)}
              meta={<>{r.code} · {r.status === "active" ? t("statusActive") : t("statusInactive")} · {t("duesShort")} <span className="nw">{formatBDTFixed(r.outstanding)}</span></>}
              end={formatBDTFixed(r.collections)} /></Link>} />

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "12px 16px", borderTop: "1px solid var(--bd)" }}>
            <span className="hint">{t("basis", { year: String(year) })}</span>
            {pageCount > 1 ? <Pagination page={page} pageCount={pageCount} basePath="/institutions"
              params={{ q: query.q || undefined, status: query.status === "all" ? undefined : query.status, sort: query.sort === "collections" ? undefined : query.sort }} />
              : <span className="hint">{t("pageOne")}</span>}
          </div>
        </section>
      )}
    </>
  );
}
