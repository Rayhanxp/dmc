import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dhakaToday } from "@/lib/period";
import { addMonths } from "@/lib/reports";
import { loadStudentProfile } from "@/lib/students-data";
import { signMedia } from "@/lib/media/sign";
import { StudentProfileView } from "@/components/students/student-profile-view";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `Kosh · ${(await getTranslations("students.profile"))("title")}` };
}

// Queries: layout (institution) + 4 here in one parallel wave = 5 (rule 12): the profile (student, fees, class history,
// dues by month, totals, what is due: student_profile), one page of payments with what each paid for (student_payments),
// open classes with default fees, fee categories; then + 1 Storage call that signs the photo URL (only when the student
// has a photo; 15-min URL) = 6. `year` only picks which year of the month grid is shown.
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string; year?: string }> }) {
  const me = await requireRole("institution_admin");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const sp = await searchParams;
  const page = z.coerce.number().int().min(1).max(10000).catch(1).parse(sp.page);
  const year = z.coerce.number().int().min(2000).max(2100).optional().catch(undefined).parse(sp.year);
  const sb = await createClient();
  const [data, locale] = await Promise.all([loadStudentProfile(sb, me.institutionId!, id, page), getLocale()]);
  if (!data) notFound();
  const photo = data.student.photoPath ? (await signMedia(sb, [data.student.photoPath]))[data.student.photoPath] ?? null : null;
  // Month labels use the same Dhaka month SQL used (student_profile.this_month).
  const m = data.thisMonth.slice(0, 7);
  return <StudentProfileView data={data} page={page} year={year} locale={locale as Locale} photo={photo} months={{ this: `${m}-01`, next: `${addMonths(m, 1)}-01`, today: dhakaToday() }} />;
}
