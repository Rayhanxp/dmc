import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Avatar, PageHeader } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Kpi } from "@/components/ui/kpi";
import { className } from "@/components/school/class-name";
import type { DashboardData, DashClass } from "@/lib/dashboard-data";
import { compareMoney, formatBDTFixed, moneyToChartNumber } from "@/lib/money";
import { formatDayMonth, formatMonth, institutionName } from "@/i18n/format";
import type { Locale } from "@/i18n/config";

const MINUS = "−";

/**
 * Institution Admin dashboard (5.5, design/IA-Dashboard.dc.html in the redesigned Kosh look). Server-rendered, no client
 * JS of its own. Every figure comes from dashboard_data (one query): the same rules as the Students, Dues and money pages.
 */
export function DashboardView({ d, locale, name, greeting, dateLabel }: {
  d: DashboardData; locale: Locale; name: string; greeting: "morning" | "afternoon" | "evening"; dateLabel: string;
}) {
  const t = useTranslations("dashboard");
  const inst = institutionName(d.institution, locale);
  const c = d.collections;
  const pct = c.changePct;
  const monthSub = pct === null ? t("kpi.noPrev")
    : pct > 0 ? <><Icon name="up" aria-hidden /> {t("kpi.up", { pct: String(pct) })}</>
    : pct < 0 ? <><Icon name="down" aria-hidden /> {t("kpi.down", { pct: String(Math.abs(pct)) })}</>
    : t("kpi.same");
  const owes = compareMoney(d.dues.total, 0) > 0;
  const waiting = compareMoney(d.finance.pending, 0) > 0;

  return (
    <>
      <PageHeader keepTitle title={t(`greet.${greeting}`, { name })} sub={t("sub", { date: dateLabel, institution: inst })}
        actions={<nav className="dash-qa" aria-label={t("actions.aria")}>
          <ButtonLink href="/collect" variant="primary" icon="collect">{t("actions.collect")}</ButtonLink>
          <ButtonLink href="/income-expense?add=expense" icon="down">{t("actions.expense")}</ButtonLink>
          <ButtonLink href="/submissions" icon="send">{t("actions.submit")}</ButtonLink>
          <ButtonLink href="/students/import" icon="upload">{t("actions.import")}</ButtonLink>
        </nav>} />

      <div className="row kpis dash-k">
        <Kpi label={t("kpi.today")} value={c.today} tone={c.todayCount > 0 ? "ok" : undefined} short sub={t("kpi.todaySub", { count: c.todayCount })} />
        <Kpi label={t("kpi.month")} value={c.month} short sub={monthSub} />
        <Kpi label={t("kpi.dues")} value={d.dues.total} tone={owes ? "er" : undefined} short sub={t("kpi.duesSub", { count: d.dues.students })} />
        <Kpi label={t("kpi.cash")} value={d.finance.available} short sub={t("kpi.cashSub")} />
        <Kpi label={t("kpi.waiting")} value={d.finance.pending} tone={waiting ? "wn" : undefined} short
          sub={waiting && d.finance.pendingSince
            ? t("kpi.waitingSub", { count: d.finance.pendingCount, date: formatDayMonth(d.finance.pendingSince, locale) })
            : t("kpi.waitingNone")} />
      </div>

      <div className="dash-grid">
        <div className="dash-col">
          <DuesByClass d={d} locale={locale} />
          <RecentPayments d={d} locale={locale} />
        </div>
        <div className="dash-col">
          <TopDues d={d} locale={locale} />
          <RecentExpenses d={d} locale={locale} />
          <Remittances d={d} locale={locale} />
        </div>
      </div>
    </>
  );
}

function Panel({ id, title, action, children, tone }: { id: string; title: ReactNode; action?: ReactNode; children: ReactNode; tone?: "er" }) {
  return (
    <section className={`cd clip dash-p ${tone === "er" ? "t-er" : ""}`} aria-labelledby={id}>
      <div className="hd"><h2 className="ch1" id={id}>{title}</h2>{action}</div>
      {children}
    </section>
  );
}

const More = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href} className="lnk nw dash-more">{children}<Icon name="chevright" aria-hidden /></Link>
);

function DuesByClass({ d, locale }: { d: DashboardData; locale: Locale }) {
  const t = useTranslations("dashboard.classes");
  const rows: (DashClass & { href: string; line: string })[] = d.classes.map((c) => ({
    ...c, href: `/dues?class=${c.id}`, line: t("line", { owing: c.owing, students: c.active }),
  }));
  if (compareMoney(d.dues.noClass, 0) > 0) {
    rows.push({ id: "none", name: t("noClass"), name_bn: null, active: 0, owing: 0, due: d.dues.noClass, href: "/dues", line: t("noClassLine") });
  }
  // Widths only (display); every amount is printed from the exact value next to the bar.
  const max = Math.max(1, ...rows.map((r) => moneyToChartNumber(r.due)));
  const any = rows.some((r) => compareMoney(r.due, 0) > 0);
  return (
    <Panel id="dash-classes" title={t("title")} action={<More href="/dues">{t("all")}</More>}>
      {!any ? <p className="empty">{t("empty")}</p> : (
        <ul className="dash-bars">
          {rows.map((r) => {
            const w = Math.round((moneyToChartNumber(r.due) / max) * 100);
            const label = r.id === "none" ? r.name : className(r, locale);
            return (
              <li key={r.id}>
                <Link href={r.href} className="dash-bar">
                  <span className="dash-bar-n"><b>{label}</b><span className="hint">{r.line}</span></span>
                  {/* the bar repeats the amount shown as text (never colour or length alone) */}
                  <span className="dash-bar-t" role="img" aria-label={t("barLabel", { name: label, amount: formatBDTFixed(r.due), pct: String(w) })}>
                    <i style={{ width: `${w}%` }} />
                  </span>
                  <b className="num nw">{formatBDTFixed(r.due)}</b>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function TopDues({ d, locale }: { d: DashboardData; locale: Locale }) {
  const t = useTranslations("dashboard.top");
  const ts = useTranslations("students.status");
  return (
    <Panel id="dash-top" tone={d.top.length ? "er" : undefined} title={t("title")} action={d.top.length ? <Chip tone="er">{t("badge", { n: String(d.top.length) })}</Chip> : undefined}>
      {d.top.length === 0 ? <p className="empty">{t("empty")}</p> : (
        <ul className="dash-list">
          {d.top.map((s) => {
            const cls = s.class ? className({ name: s.class, name_bn: s.class_bn }, locale) : null;
            const meta = [cls && (s.section ? `${cls} · ${s.section}` : cls), s.oldest && t("oldest", { month: formatMonth(s.oldest, locale) })]
              .filter(Boolean).join(" · ");
            return (
              <li key={s.id}>
                <Link href={`/students/${s.id}`} className="li dash-li">
                  <Avatar name={s.name} />
                  <div className="m"><b>{s.name}</b><span>{meta}{s.status !== "active" && <> · {ts(s.status as "inactive")}</>}</span></div>
                  <div className="a num nw due">{formatBDTFixed(s.due)}</div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function RecentPayments({ d, locale }: { d: DashboardData; locale: Locale }) {
  const t = useTranslations("dashboard.payments");
  const tm = useTranslations("payments.method");
  const method = (m: string) => (tm.has(m as "cash") ? tm(m as "cash") : m);
  return (
    <Panel id="dash-pay" title={t("title")} action={<More href="/statements?report=payments">{t("all")}</More>}>
      {d.payments.length === 0 ? <p className="empty">{t("empty")}</p> : (
        <ul className="dash-list">
          {d.payments.map((p) => {
            const cls = p.class ? (p.section ? `${p.class} · ${p.section}` : p.class) : null;
            return (
              <li key={p.id}>
                <Link href={`/students/${p.studentId}`} className="li dash-li">
                  <Avatar name={p.name} />
                  <div className="m"><b>{p.name}</b>
                    <span>{[cls, method(p.method), formatDayMonth(p.paidAt, locale)].filter(Boolean).join(" · ")} · <span className="num">{p.receipt}</span></span></div>
                  <div className="a num nw ok-t">{formatBDTFixed(p.amount)}</div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function RecentExpenses({ d, locale }: { d: DashboardData; locale: Locale }) {
  const t = useTranslations("dashboard.expenses");
  const tl = useTranslations("finance.list");
  const tc = useTranslations("finance.cat");
  return (
    <Panel id="dash-exp" title={t("title")} action={<More href="/income-expense">{t("all")}</More>}>
      {d.expenses.length === 0 ? <p className="empty">{t("empty")}</p> : (
        <ul className="dash-list">
          {d.expenses.map((e) => {
            const hq = e.paidBy === "headquarters";
            const cat = e.categoryCode ? tc(`expense.${e.categoryCode}` as never) : e.categoryName ?? "—";
            return (
              <li key={e.id} className="li">
                <div className="m"><b>{e.note?.trim() || cat}</b>
                  <span>{[e.note?.trim() ? cat : null, formatDayMonth(`${e.date}T12:00:00+06:00`, locale), e.recorder].filter(Boolean).join(" · ")}</span></div>
                <span className={`fe-tag ${hq ? "hq" : "own"}`}>{hq ? tl("byHq") : tl("byYou")}</span>
                <div className="a num nw">{MINUS} {formatBDTFixed(e.amount)}</div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function Remittances({ d, locale }: { d: DashboardData; locale: Locale }) {
  const t = useTranslations("dashboard.remit");
  const ts = useTranslations("payments.status");
  const tm = useTranslations("payments.method");
  const tone = { pending: "wn", approved: "ok", rejected: "er", reversed: "nt" } as const;
  return (
    <Panel id="dash-rem" title={t("title")} action={<More href="/submissions">{t("all")}</More>}>
      {d.remittances.length === 0 ? <p className="empty">{t("empty")}</p> : (
        <ul className="dash-list">
          {d.remittances.map((r) => (
            <li key={r.id} className="li">
              <div className="m"><b className="num">{formatBDTFixed(r.amount)}</b>
                <span>{[formatDayMonth(r.submittedAt, locale), r.method && (tm.has(r.method as "cash") ? tm(r.method as "cash") : r.method), r.psNo]
                  .filter(Boolean).join(" · ")}</span></div>
              <Chip tone={tone[r.status] ?? "nt"}>{ts(r.status)}</Chip>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
