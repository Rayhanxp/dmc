import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addMonths, dhakaMonth } from "@/lib/reports";
import { dhakaToday } from "@/lib/period";
import { financeQuery, loadCategories, loadFinanceEntries, loadFinanceSummary, readFinanceParams } from "@/lib/finance-data";
import { PageHeader } from "@/components/ui/feedback";
import { FinanceCards, FinanceList } from "@/components/finance/finance-view";
import { AddEntryButton, CategoriesButton } from "@/components/finance/entry-dialogs";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `Kosh · ${(await getTranslations("finance"))("title")}` };
}

const MONTHS_BACK = 36;

// Income & expenses (5.4). Queries: layout + 3 in one parallel wave = 4 (rule 12): the cards and month summary
// (finance_summary), one page of entries with recorder names and the count (finance_entries), the categories.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireRole("institution_admin");
  const inst = me.institutionId!;
  const sp = await searchParams;
  const p = readFinanceParams(sp);
  const sb = await createClient();
  const [summary, list, categories, locale, t] = await Promise.all([
    loadFinanceSummary(sb, inst, p.month), loadFinanceEntries(sb, inst, p), loadCategories(sb, inst), getLocale(), getTranslations("finance"),
  ]);
  const now = dhakaMonth();
  const months = Array.from({ length: MONTHS_BACK }, (_, i) => addMonths(now, -i));
  const q = new URLSearchParams(financeQuery(p, { month: p.month }));
  const today = dhakaToday();
  return (
    <>
      <PageHeader title={t("title")} sub={t("sub")} actions={<>
        <CategoriesButton categories={categories} />
        <AddEntryButton kind="income" side="ia" categories={categories} today={today} />
        <AddEntryButton kind="expense" side="ia" categories={categories} today={today} cap={summary.cap} primary autoOpen={sp.add === "expense"} />
      </>} />
      <FinanceCards side="ia" s={summary} locale={locale as Locale} />
      <FinanceList side="ia" list={list} s={summary} p={p} categories={categories} locale={locale as Locale} basePath="/income-expense"
        meId={me.id} exportHref={`/api/finance/export?${q}`} months={months} />
    </>
  );
}
