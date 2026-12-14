import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { InstitutionShell } from "@/components/shell/app-shell";
import { institutionNav } from "@/components/shell/nav-config";
import { PageHeader } from "@/components/ui/feedback";
import { Card, CardHeader } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { Icon } from "@/components/ui/icons";
import { Kpi } from "@/components/ui/kpi";
import { DataTable, ListRow } from "@/components/ui/table";
import { formatBDT, formatBDTFixed } from "@/lib/money";
import { SAMPLE_PAYMENTS } from "../sample";

export const metadata = { title: "Kosh · Institution shell preview (dev)" };

// Shell preview with SAMPLE data (dev only). The real Dashboard is rebuilt on live data in Phase 5.
export default async function Page() {
  return (
    <InstitutionShell {...institutionNav(await getTranslations("nav"), "/dev/ui/ia")} institution={{ name: "Dhaka Management College", code: "DMC-001" }}
      user={{ name: "Kamal Hossain", role: "Institution Admin", email: "admin@example.com" }}>
      <PageHeader title="Dashboard" sub="আজকের অবস্থা · নমুনা ডেটা (dev)" />
      <div className="row qas">
        <Link href="/dev/ui" className="qa"><span className="i"><Icon name="collect" /></span>Collect fee</Link>
        <Link href="/dev/ui" className="qa"><span className="i"><Icon name="adduser" /></span>Add student</Link>
        <Link href="/dev/ui" className="qa"><span className="i"><Icon name="swap" /></span>Income / expense</Link>
        <Link href="/dev/ui" className="qa"><span className="i"><Icon name="send" /></span>Submit payment</Link>
      </div>
      <div className="row kpis">
        <Kpi label="আজকের আদায়" value="18000.50" icon="up" tone="ok" sub="৩টি পেমেন্ট" />
        <Kpi label="এই মাসের আদায়" value="312500" icon="receipt" />
        <Kpi label="বকেয়া" value="145000" icon="clock" tone="er" sub="৩২ জন শিক্ষার্থী" />
        <Kpi label="Available" value="476000" icon="wallet" tone="pr" sub={`Remit করা যাবে ${formatBDT("356000")} (Pending বাদে)`} />
      </div>
      <Card clip>
        <CardHeader title="সাম্প্রতিক পেমেন্ট" />
        <div style={{ height: 12 }} />
        <DataTable caption="Recent payments" rows={SAMPLE_PAYMENTS} rowKey={(r) => r.id}
          columns={[
            { key: "s", header: "Student", rowHeader: true, cell: (r) => <>{r.student}<small>{r.cls}</small></> },
            { key: "r", header: "Receipt", cell: (r) => <span className="num">{r.receipt}</span> },
            { key: "m", header: "Method", cell: (r) => <Chip tone="nt">{r.method}</Chip> },
            { key: "t", header: "When", cell: (r) => r.at },
            { key: "a", header: "Amount", align: "right", cell: (r) => formatBDTFixed(r.amount) },
          ]}
          mobile={(r) => <ListRow title={r.student} meta={`${r.receipt} · ${r.at}`} end={formatBDTFixed(r.amount)} />} />
      </Card>
    </InstitutionShell>
  );
}
