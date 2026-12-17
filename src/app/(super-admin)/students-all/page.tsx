import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { SaStudentsView } from "@/components/super-admin/sa-students-view";
import { loadSaStudents } from "@/lib/sa-data";
import { readSaStudentParams } from "@/lib/sa-params";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `CMS · ${(await getTranslations("saStudents"))("title")}` };
}

/** Students of every institution (6b, read only). Layout + 4 queries (+ 1 Storage call when a row has a photo). */
export default async function StudentsAll({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireRole("super_admin");
  const p = readSaStudentParams(await searchParams);
  const [data, locale] = await Promise.all([loadSaStudents(await createClient(), p), getLocale()]);
  return <SaStudentsView data={data} p={p} locale={locale as Locale} />;
}
