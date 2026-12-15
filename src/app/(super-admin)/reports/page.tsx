import { requireRole } from "@/lib/auth";
import { ReportsView } from "@/components/reports/reports-view";
import { loadReportsPage } from "@/components/reports/load-reports";

export default async function Reports({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireRole("super_admin");
  const props = await loadReportsPage(await searchParams, "/reports", true);
  return <ReportsView {...props} />;
}
