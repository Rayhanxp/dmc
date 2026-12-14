import { getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { SecurityPage } from "@/components/settings/security-page";

export async function generateMetadata() {
  return { title: `Kosh · ${(await getTranslations("security"))("pageTitle")}` };
}

export default async function Page() {
  return <SecurityPage me={await requireRole("institution_admin")} />;
}
