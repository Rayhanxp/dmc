import { requireRole } from "@/lib/auth";
import { ReportsView } from "@/components/reports/reports-view";
import { loadReportsPage } from "@/components/reports/load-reports";

export default async function Statements({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireRole("institution_admin");
  const props = await loadReportsPage(await searchParams, "/statements", false);
  return <ReportsView {...props} />;
}
