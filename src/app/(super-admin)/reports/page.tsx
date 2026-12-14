import { requireRole } from "@/lib/auth";
import { ReportsView } from "@/components/shared/reports-view";

export default async function Reports({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireRole("super_admin");
  return <ReportsView basePath="/reports" isSuper raw={await searchParams} />;
}
