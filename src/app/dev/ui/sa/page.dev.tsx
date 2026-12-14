import { getTranslations } from "next-intl/server";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";
import { Avatar, Banner, PageHeader } from "@/components/ui/feedback";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { Kpi } from "@/components/ui/kpi";
import { DataTable, ListRow } from "@/components/ui/table";
import { formatBDT, formatBDTFixed, formatBDTShort } from "@/lib/money";
import { SAMPLE_INSTITUTIONS, SAMPLE_TOTALS } from "../sample";

export const metadata = { title: "Kosh · SA shell preview (dev)" };

// Shell preview with SAMPLE data (dev only). The real Overview is rebuilt on live data in Phase 4.
export default async function Page() {
  return (
    <SuperAdminShell {...superAdminNav(await getTranslations("nav"), 3, "/dev/ui/sa")} institutionCount={SAMPLE_INSTITUTIONS.length} user={{ name: "Super Admin", role: "Platform owner", email: "owner@example.com" }}>
      <PageHeader title="Overview" sub="সব প্রতিষ্ঠানের এই মাসের অবস্থা · নমুনা ডেটা (dev)" actions={<ButtonLink href="/dev/ui" icon="report">Gallery</ButtonLink>} />
      <Banner title="৩টি payment submission অনুমোদনের অপেক্ষায়" action={<ButtonLink href="/dev/ui" variant="primary" size="sm">Review</ButtonLink>}>
        মোট {formatBDT(SAMPLE_TOTALS.pending)} — অনুমোদনের আগে প্রাপ্ত হিসেবে গোনা হয় না।
      </Banner>
      <div className="row kpis">
        <Kpi label="Combined income" value={SAMPLE_TOTALS.collected} icon="up" sub={`${SAMPLE_INSTITUTIONS.length}টি প্রতিষ্ঠান`} short />
        <Kpi label="Combined expenses" value={SAMPLE_TOTALS.expenses} icon="down" short />
        <Kpi label="Received by you" value={SAMPLE_TOTALS.sent} icon="send" tone="ok" sub="শুধু approved" short />
        <Kpi label="Pending approval" value={SAMPLE_TOTALS.pending} icon="clock" tone="wn" sub="৩টি submission" short />
      </div>
      <Card clip>
        <CardHeader title="Institutions" sub="এই মাস" />
        <div style={{ height: 12 }} />
        <DataTable caption="Institutions" rows={SAMPLE_INSTITUTIONS} rowKey={(r) => r.id}
          columns={[
            { key: "n", header: "Institution", rowHeader: true, cell: (r) => <span className="nm"><Avatar name={r.name} /><span><b>{r.name}</b><small>{r.code}</small></span></span> },
            { key: "c", header: "Collected", align: "right", cell: (r) => formatBDTFixed(r.collected) },
            { key: "e", header: "Expenses", align: "right", cell: (r) => formatBDTFixed(r.expenses) },
            { key: "s", header: "Sent to you", align: "right", cell: (r) => <>{formatBDTFixed(r.sent)}{Number(r.pending) > 0 && <span className="pn">+{formatBDTFixed(r.pending)} pending</span>}</> },
            { key: "st", header: "Status", cell: (r) => r.status === "active" ? <Chip tone="ok">Active</Chip> : <Chip tone="nt">Inactive</Chip> },
          ]}
          footer={["Total", formatBDTFixed(SAMPLE_TOTALS.collected), formatBDTFixed(SAMPLE_TOTALS.expenses), formatBDTFixed(SAMPLE_TOTALS.sent), ""]}
          mobile={(r) => <ListRow lead={<Avatar name={r.name} />} title={r.name} meta={r.code} end={formatBDTShort(r.collected)} />} />
      </Card>
    </SuperAdminShell>
  );
}
