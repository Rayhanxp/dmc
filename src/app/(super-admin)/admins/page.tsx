import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { currentEmailMode } from "@/lib/auth-link-server";
import { AdminsView } from "@/components/super-admin/admins-view";
import { loadAdmins } from "@/lib/sa-data";
import { readAdminParams } from "@/lib/sa-params";
import { dhakaToday } from "@/lib/period";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `CMS · ${(await getTranslations("adminMgmt"))("title")}` };
}

/** Admin management (6b). Layout + 2 queries (+ 1 Storage call when an admin has a picture). */
export default async function Admins({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireRole("super_admin");
  const p = readAdminParams(await searchParams);
  const [d, locale] = await Promise.all([loadAdmins(await createClient(), p), getLocale()]);
  return <AdminsView d={d} p={p} meId={me.id} today={dhakaToday()} locale={locale as Locale} emailMode={currentEmailMode()} />;
}
