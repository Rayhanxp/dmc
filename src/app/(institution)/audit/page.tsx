import { AuditTable } from "@/components/shared/audit-table";

export default function Audit() {
  return (<><h1 className="mb-6 text-2xl font-semibold text-slate-900">Audit log</h1><AuditTable showInstitution={false} /></>);
}
