import { getLocale } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { OverviewView } from "@/components/overview/overview-view";
import { loadOverview } from "@/lib/institution-data";
import { dhakaToday, resolvePeriod } from "@/lib/period";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export default async function Overview({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const today = dhakaToday();
  const period = resolvePeriod({ p: sp.p, from: sp.from, to: sp.to }, today);
  const locale = (await getLocale()) as Locale;
  const sb = await createClient();
  // One call (overview_data, 029): institution rows, previous period, pending, 12 months, owner's net.
  const { rows, prevCollections, pending, months, ownerNet } = await loadOverview(sb, period);
  return <OverviewView period={period} today={today} locale={locale} rows={rows} prevCollections={prevCollections} pending={pending} months={months} ownerNet={ownerNet} />;
}
