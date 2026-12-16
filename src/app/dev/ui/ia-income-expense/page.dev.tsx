import { getLocale, getTranslations } from "next-intl/server";
import { InstitutionShell } from "@/components/shell/app-shell";
import { institutionNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { PageHeader } from "@/components/ui/feedback";
import { FinanceCards, FinanceList } from "@/components/finance/finance-view";
import { AddEntryButton, CategoriesButton } from "@/components/finance/entry-dialogs";
import type { Locale } from "@/i18n/config";
import { CATEGORIES, EMPTY_SUMMARY, ME, MONTHS, SUMMARY, filtered, params } from "../finance-sample";

export const metadata = { title: "Kosh · Institution income & expenses preview (dev)" };

// Dev-only preview of the Institution Admin's Income & expenses page (5.4) with invented figures. ?type=expense|income;
// ?v=none an institution with no entries yet.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const none = sp.v === "none";
  const p = params(sp);
  const s = none ? EMPTY_SUMMARY : SUMMARY;
  const t = await getTranslations("finance");
  const locale = (await getLocale()) as Locale;
  return (
    <NavPathOverride path="/income-expense"><InstitutionShell {...institutionNav(await getTranslations("nav"))} institution={{ name: "Dhaka Management College", code: "DMC-001" }}
      user={{ name: "Kamal Hossain", role: "Institution Admin", email: "admin@example.com" }}>
      <PageHeader title={t("title")} sub={t("sub")} actions={<>
        <CategoriesButton categories={CATEGORIES} />
        <AddEntryButton kind="income" side="ia" categories={CATEGORIES} today="2026-12-16" />
        <AddEntryButton kind="expense" side="ia" categories={CATEGORIES} today="2026-12-16" cap={s.cap} primary />
      </>} />
      <FinanceCards side="ia" s={s} locale={locale} />
      <FinanceList side="ia" list={none ? { rows: [], total: 0 } : filtered(p)} s={s} p={p} categories={CATEGORIES} locale={locale}
        basePath="/dev/ui/ia-income-expense" meId={ME} exportHref="#" months={MONTHS} />
    </InstitutionShell></NavPathOverride>
  );
}
