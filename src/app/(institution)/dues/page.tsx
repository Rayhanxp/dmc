import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addMonths, dhakaMonth } from "@/lib/reports";
import { loadDues, readDuesParams } from "@/lib/dues-data";
import { DuesView, type DuesOptions } from "@/components/dues/dues-view";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `Kosh · ${(await getTranslations("dues"))("title")}` };
}

/** How far back the month pickers go (filter and class waiver). Older months are still in the list without a filter. */
const MONTHS_BACK = 36;

// Queries: layout (institution) + 4 here in one parallel wave = 5 (rule 12): one page of students who owe with the
// count, total and oldest month for the whole filter (dues_list), class names, sections in use, fee categories.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireRole("institution_admin");
  const p = readDuesParams(await searchParams);
  const sb = await createClient();
  const [data, classes, sections, fees, locale] = await Promise.all([
    loadDues(sb, me.institutionId!, p),
    sb.from("classes").select("id, name, name_bn").is("archived_at", null).order("sort_order").order("name").limit(300),
    sb.rpc("student_sections", { p_inst: me.institutionId }),
    sb.from("fee_types").select("id, name, name_bn, frequency").neq("frequency", "opening_balance").order("name").limit(200),
    getLocale(),
  ]);
  for (const [r, what] of [[classes, "classes"], [sections, "student_sections"], [fees, "fee_types"]] as const) {
    if (r.error) throw new Error(`${what}: ${r.error.message}`);
  }
  const now = dhakaMonth();
  const opts: DuesOptions = {
    classes: classes.data ?? [], sections: (sections.data ?? []) as string[],
    feeTypes: (fees.data ?? []).map((f) => ({ id: f.id as string, name: f.name as string, nameBn: f.name_bn as string | null, frequency: f.frequency as "monthly" | "one_time" })),
    months: Array.from({ length: MONTHS_BACK }, (_, i) => addMonths(now, -i)), thisMonth: now,
  };
  return <DuesView data={data} p={p} opts={opts} locale={locale as Locale} />;
}
