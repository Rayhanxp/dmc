import { getTranslations } from "next-intl/server";
import { AuditTable } from "@/components/shared/audit-table";

export default async function Audit() {
  const t = await getTranslations("audit");
  return (<><h1 className="mb-6 text-2xl font-semibold text-slate-900">{t("title")}</h1><AuditTable showInstitution={false} /></>);
}
