import { useTranslations } from "next-intl";
import { formatStudentNo } from "@/lib/student-no";
import type { ReactNode } from "react";
import type { Locale } from "@/i18n/config";
import { formatDate, formatDateTime, formatMonth, institutionName } from "@/i18n/format";
import { formatBDTFixed } from "@/lib/money";
import { AUDIT_GROUPS, AUDIT_PAGE, SUPER_ACTIONS, type AuditParams, type AuditRow } from "@/lib/audit";
import { EmptyState, Notice, PageHeader } from "@/components/ui/feedback";
import { Pagination } from "@/components/ui/pagination";
import { DataTable, ListRow, type Column } from "@/components/ui/table";
import { Icon } from "@/components/ui/icons";
import { MonthField } from "@/components/ui/month-field";

type Inst = { id: string; name: string; name_bn: string | null };
export type AuditViewProps = {
  basePath: string; isSuper: boolean; p: AuditParams; rows: AuditRow[]; count: number; failed: boolean;
  institutions: Inst[]; actors: { id: string; full_name: string }[]; locale: Locale; minYear: number; maxYear: number;
};

/** Keys in the order they read best; long free text (reason, note, address) goes on its own line. */
const ORDER = ["code", "student_no", "student_code", "name", "father_name", "mother_name", "student_phone", "name_bn", "count", "names", "level", "sort_order", "frequency", "receipt_no", "ps_no", "amount", "method", "period", "paid_on", "approved_at", "reference", "kind", "category", "source", "paid_by", "date",
  "status", "class", "section", "fee", "from", "to", "month", "fees_from", "admitted_on", "months", "students", "total", "existing", "previous_balance", "created", "skipped", "charges", "opening", "admission_only", "full_name", "eiin", "board_college_code", "established_year", "phone"] as const;
const LONG = ["changes", "fees", "before", "after", "reason", "note", "address"] as const;
const STUDENT_STATUS = new Set(["active", "inactive", "graduated"]);

/** A changed field as 033 writes it: {from, to} (either may be null). */
const pair = (v: unknown): [unknown, unknown] | null =>
  v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 2 && "from" in v && "to" in v
    ? [(v as { from: unknown }).from, (v as { to: unknown }).to] : null;
const shown = (d: Record<string, unknown>) => Object.keys(d).filter((k) => d[k] !== null && d[k] !== "");
export const hasDetails = (d: Record<string, unknown>) => shown(d).length > 0;

/** `details` JSON → labelled, localized text. Unknown keys still show (as key: value), never as raw JSON. */
export function AuditDetails({ d, locale }: { d: Record<string, unknown>; locale: Locale }) {
  const t = useTranslations("audit.fields");
  const tm = useTranslations("payments.method");
  const ti = useTranslations("institution");
  const tf = useTranslations("school.fees");
  const tl = useTranslations("school.classes.levels");
  const ts = useTranslations("students.status");
  const tk = useTranslations("finance.kind");
  const tc = useTranslations("finance.cat");
  const value = (k: string, v: unknown): ReactNode => {
    if (v === null || v === undefined || v === "") return "—";
    if (Array.isArray(v)) return v.map((x) => String(x)).join(", ");
    const ft = pair(v);   // 033 institution_update / profile edits: {field: {from, to}}
    if (ft) return <span className="nw">{value(k, ft[0])} → {value(k, ft[1])}</span>;
    if (typeof v === "object") return String(JSON.stringify(v));
    const s = String(v);
    if (k === "amount" || k === "total" || k === "previous_balance" || k === "charges" || k === "opening") return <span className="num">{formatBDTFixed(s)}</span>;
    if (typeof v === "boolean") return v ? t("yes") : t("no");
    if (k === "student_no") return <span className="num">{formatStudentNo(s)}</span>;
    if (k === "method") return tm.has(s as "cash") ? tm(s as "cash") : s;
    if (k === "frequency") return s === "monthly" ? tf("monthly") : s === "one_time" ? tf("oneTime") : s;
    if (k === "level") return tl.has(s as "degree") ? tl(s as "degree") : s;
    if (k === "period" || k === "month" || k === "fees_from") return formatMonth(s.slice(0, 7), locale);
    if (k === "paid_on" || k === "approved_at" || k === "admitted_on" || k === "date") return formatDate(s, locale);
    if (k === "paid_by") return s === "headquarters" ? t("paidByHq") : s === "institution" ? t("paidByInst") : s;
    if (k === "kind") return s === "expense" || s === "income" ? tk(s) : s;
    if (k === "category" && tc.has(`expense.${s}` as never)) return tc(`expense.${s}` as never);
    if (k === "source" && tc.has(`income.${s}` as never)) return tc(`income.${s}` as never);
    if (k === "status") return s === "active" ? ti("active") : s === "inactive" ? ti("inactive") : s;
    if ((k === "from" || k === "to") && STUDENT_STATUS.has(s)) return ts(s as "active");
    if (k === "student_status" && STUDENT_STATUS.has(s)) return ts(s as "active");
    if ((k === "from" || k === "to") && /^\d{4}-\d{2}-01$/.test(s)) return formatMonth(s.slice(0, 7), locale);   // fee_backfill months
    return s;
  };
  /** `changes` {field: [old, new]} → "Field: old → new"; `before`/`after`/`fees` {fee name: amount} → "Name ৳ x";
   *  a student's own fee (`student_fee_set`) has a bare amount in `before`/`after`. */
  const long = (k: string, v: unknown): ReactNode => {
    if ((k === "before" || k === "after") && (typeof v === "number" || typeof v === "string") && v !== "") return <span className="num">{formatBDTFixed(String(v))}</span>;
    if (!v || typeof v !== "object" || Array.isArray(v)) return String(v);
    if (pair(v)) return value(k, v);
    const entries = Object.entries(v as Record<string, unknown>);
    if (k === "changes") {
      return entries.map(([f, pair], i) => {
        const [a, b] = Array.isArray(pair) ? pair : [null, pair];
        return <span key={f} className="nw">{i > 0 && "; "}{label(f)}: {value(f, a)} → {value(f, b)}</span>;
      });
    }
    if (!entries.length) return "—";
    return entries.map(([n, amt], i) => <span key={n} className="nw">{i > 0 && ", "}{n} <span className="num">{formatBDTFixed(String(amt))}</span></span>);
  };
  const label = (k: string) => (t.has(k as "amount") ? t(k as "amount") : k);
  const keys = shown(d);
  const known = new Set<string>([...ORDER, ...LONG]);
  const inline = [...ORDER.filter((k) => keys.includes(k)), ...keys.filter((k) => !known.has(k))];
  const longKeys = LONG.filter((k) => keys.includes(k));
  if (!inline.length && !longKeys.length) return null;
  return (
    <div className="ad">
      {inline.length > 0 && (
        <div className="ad-l">
          {inline.map((k) => <span key={k}><span className="ad-k">{label(k)}</span> {value(k, d[k])}</span>)}
        </div>
      )}
      {longKeys.map((k) => <div key={k} className="ad-t"><span className="ad-k">{label(k)}</span> {long(k, d[k])}</div>)}
    </div>
  );
}

/** Audit log (Super Admin `/audit-logs`, Institution Admin `/audit`). Pure view; the URL is the state (GET form). */
export function AuditView({ basePath, isSuper, p, rows, count, failed, institutions, actors, locale, minYear, maxYear }: AuditViewProps) {
  const t = useTranslations("audit");
  const tc = useTranslations("shell");
  const actionLabel = (a: string) => (t.has(`actions.${a}` as "actions.create") ? t(`actions.${a}` as "actions.create") : a);
  // A head-office expense is only ever recorded by the Super Admin (027), whose name an Institution Admin cannot read.
  const who = (r: AuditRow) => r.who ?? (!r.actorId ? t("system")
    : SUPER_ACTIONS.has(r.action) || (r.action === "record_expense" && r.details.paid_by === "headquarters") ? t("superAdmin") : t("otherAdmin"));
  const inst = (r: AuditRow) => (r.inst ? institutionName(r.inst, locale) : null);
  const pageCount = Math.max(1, Math.ceil(count / AUDIT_PAGE));
  const params: Record<string, string | undefined> = { from: p.from, to: p.to, inst: p.inst ?? undefined, actor: p.actor ?? undefined, action: p.action ?? undefined };
  const filtered = !!(p.inst || p.actor || p.action);

  const cols: Column<AuditRow>[] = [
    { key: "t", header: t("time"), cell: (r) => <span className="num nw">{formatDateTime(r.at, locale)}</span>, width: "150px" },
    { key: "a", header: t("action"), cell: (r) => <b className="nw">{actionLabel(r.action)}</b>, rowHeader: true },
    { key: "w", header: t("who"), cell: (r) => who(r) },
    ...(isSuper ? [{ key: "i", header: t("institution"), cell: (r: AuditRow) => inst(r) ?? <span className="hint">—</span> }] : []),
    { key: "d", header: t("details"), cell: (r) => (hasDetails(r.details) ? <AuditDetails d={r.details} locale={locale} /> : <span className="hint">—</span>), width: "40%" },
  ];

  return (
    <>
      <PageHeader title={t("title")} sub={t("sub")} />
      <form method="get" action={basePath} className="cd rp-form" aria-label={t("filtersAria")}>
        <MonthField label={t("from")} prefix="f" value={p.from} minYear={minYear} maxYear={maxYear} />
        <MonthField label={t("to")} prefix="t" value={p.to} minYear={minYear} maxYear={maxYear} />
        <label className="fl rp-inst"><span className="flb">{t("action")}</span>
          <select className="in" name="action" defaultValue={p.action ?? ""}>
            <option value="">{t("actionAll")}</option>
            {(Object.keys(AUDIT_GROUPS) as (keyof typeof AUDIT_GROUPS)[]).map((g) => (
              <optgroup key={g} label={t(`groups.${g}`)}>
                {AUDIT_GROUPS[g].map((a) => <option key={a} value={a}>{actionLabel(a)}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        {isSuper && (
          <label className="fl rp-inst"><span className="flb">{t("institution")}</span>
            <select className="in" name="inst" defaultValue={p.inst ?? ""}>
              <option value="">{tc("allInstitutions")}</option>
              {institutions.map((i) => <option key={i.id} value={i.id}>{institutionName(i, locale)}</option>)}
            </select>
          </label>
        )}
        {isSuper && (
          <label className="fl rp-inst"><span className="flb">{t("who")}</span>
            <select className="in" name="actor" defaultValue={p.actor ?? ""}>
              <option value="">{t("actorAll")}</option>
              {actors.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
            </select>
          </label>
        )}
        <button type="submit" className="bt p rp-go"><Icon name="search" />{t("apply")}</button>
      </form>

      {failed && <Notice tone="er">{t("loadError")}</Notice>}
      {!failed && (
        <section className="cd clip au-list">
          <DataTable caption={t("title")} columns={cols} rows={rows} rowKey={(r) => r.id}
            state={rows.length === 0 ? { kind: "empty", icon: "shield", title: filtered ? t("emptyFiltered") : t("empty") } : undefined}
            mobile={(r) => <ListRow title={actionLabel(r.action)}
              meta={<>{[who(r), isSuper ? inst(r) : null, formatDateTime(r.at, locale)].filter(Boolean).join(" · ")}<AuditDetails d={r.details} locale={locale} /></>} />} />
          <Pagination page={p.page} pageCount={pageCount} total={count} basePath={basePath} params={params} />
        </section>
      )}
      {!failed && rows.length === 0 && p.page > 1 && <EmptyState title={t("pastEnd")} />}
      <p className="hint rp-note">{t("note", { from: formatMonth(p.from, locale), to: formatMonth(p.to, locale) })}</p>
    </>
  );
}
