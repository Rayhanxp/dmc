import { requireRole } from "@/lib/auth";
import { ReportsView } from "@/components/shared/reports-view";

export default async function Statements({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireRole("institution_admin");
  return <ReportsView basePath="/statements" isSuper={false} raw={await searchParams} />;
}
