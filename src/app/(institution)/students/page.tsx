import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dhakaToday } from "@/lib/period";
import { addMonths, dhakaMonth } from "@/lib/reports";
import { loadStudentList, readListParams } from "@/lib/students-data";
import { StudentsView } from "@/components/students/students-view";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `Kosh · ${(await getTranslations("students"))("title")}` };
}

// Queries: layout (institution) + 4 here in one parallel wave = 5 (rule 12): one page of students with total and dues
// (student_list), status counts + sections (student_filters), open classes with default fees, active fee categories.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireRole("institution_admin");
  const p = readListParams(await searchParams);
  const [data, locale] = await Promise.all([loadStudentList(await createClient(), me.institutionId!, p), getLocale()]);
  const m = dhakaMonth();
  return <StudentsView data={data} p={p} locale={locale as Locale} months={{ this: `${m}-01`, next: `${addMonths(m, 1)}-01`, today: dhakaToday() }} />;
}
