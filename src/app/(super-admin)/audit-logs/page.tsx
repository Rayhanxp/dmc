import { getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { AuditView } from "@/components/audit/audit-view";
import { loadAuditPage } from "@/components/audit/load-audit";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `Kosh · ${(await getTranslations("audit"))("title")}` };
}

export default async function AuditLogs({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireRole("super_admin");
  const props = await loadAuditPage(await searchParams, "/audit-logs", true);
  return <AuditView {...props} />;
}
