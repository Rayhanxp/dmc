import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { dhakaToday } from "@/lib/period";
import { addMonths } from "@/lib/reports";
import { loadStudentProfile } from "@/lib/students-data";
import { signMedia } from "@/lib/media/sign";
import { StudentProfileView } from "@/components/students/student-profile-view";
import { institutionName } from "@/i18n/format";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `Kosh · ${(await getTranslations("students.profile"))("title")}` };
}

// Super Admin → an institution → one student, READ ONLY (PR 5.3c). The same profile component the Institution Admin
// sees, with every write action left out (the database refuses them too: supabase/tests/sa-readonly.test.mjs).
// Queries: layout + 3 here in one parallel wave (rule 12): student_profile, student_payments (one page), the
// institution's name; then + 1 Storage call signing the photo (view only, 15-min URL; only when there is a photo). 404 unless the student belongs to the institution in the URL. Views are not audited
// (developer decision, 5.3c: off until there is a second Super Admin or support staff).
export default async function Page({ params, searchParams }: {
  params: Promise<{ id: string; sid: string }>; searchParams: Promise<{ page?: string; year?: string }>;
}) {
  const { id, sid } = await params;
  const uuid = z.string().uuid();
  if (!uuid.safeParse(id).success || !uuid.safeParse(sid).success) notFound();
  const sp = await searchParams;
  const page = z.coerce.number().int().min(1).max(10000).catch(1).parse(sp.page);
  const year = z.coerce.number().int().min(2000).max(2100).optional().catch(undefined).parse(sp.year);
  const sb = await createClient();
  const [data, inst, locale] = await Promise.all([
    loadStudentProfile(sb, id, sid, page, true),
    sb.from("institutions").select("name, name_bn").eq("id", id).maybeSingle(),
    getLocale(),
  ]);
  if (inst.error) throw new Error(`institution: ${inst.error.message}`);
  if (!data || !inst.data) notFound();
  const photo = data.student.photoPath ? (await signMedia(sb, [data.student.photoPath]))[data.student.photoPath] ?? null : null;
  const m = data.thisMonth.slice(0, 7);
  return <StudentProfileView data={data} page={page} year={year} locale={locale as Locale} photo={photo}
    months={{ this: `${m}-01`, next: `${addMonths(m, 1)}-01`, today: dhakaToday() }}
    ro={{ base: `/institutions/${id}`, instName: institutionName(inst.data, locale as Locale) }} />;
}
