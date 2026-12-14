"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Button, ButtonLink, IconButton } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { Avatar, Banner, EmptyState, Notice, PageHeader, Skeleton } from "@/components/ui/feedback";
import { Field, Input, MoneyInput, Select, Switch, Textarea } from "@/components/ui/field";
import { Icon } from "@/components/ui/icons";
import { Kpi, KpiSkeleton } from "@/components/ui/kpi";
import { Menu } from "@/components/ui/menu";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import { DataTable, ListRow, type Column } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { ThemeChoices, ThemeToggle } from "@/components/ui/theme-toggle";
import { ToastProvider, useToast } from "@/components/ui/toast";
import { formatBDT, formatBDTFixed, formatBDTShort } from "@/lib/money";
import { SAMPLE_INSTITUTIONS, SAMPLE_TOTALS, type SampleInst } from "./sample";

function Sec({ title, children }: { title: string; children: ReactNode }) {
  return <section className="gal-sec"><div className="lb">{title}</div>{children}</section>;
}
const Row = ({ children }: { children: ReactNode }) => <div className="row" style={{ alignItems: "center", gap: 10 }}>{children}</div>;

const cols: Column<SampleInst>[] = [
  { key: "n", header: "Institution", rowHeader: true, cell: (r) => <span className="nm"><Avatar name={r.name} /><span><b>{r.name}</b><small>{r.code}</small></span></span> },
  { key: "c", header: "Collected", align: "right", cell: (r) => <span className="num">{formatBDTFixed(r.collected)}</span> },
  { key: "e", header: "Expenses", align: "right", cell: (r) => <span className="num">{formatBDTFixed(r.expenses)}</span> },
  { key: "s", header: "Sent to you", align: "right", cell: (r) => <span className="num">{formatBDTFixed(r.sent)}{Number(r.pending) > 0 && <span className="pn">+{formatBDTFixed(r.pending)} pending</span>}</span> },
  { key: "st", header: "Status", cell: (r) => r.status === "active" ? <Chip tone="ok">Active</Chip> : <Chip tone="nt">Inactive</Chip> },
];
const mobileRow = (r: SampleInst) => <ListRow lead={<Avatar name={r.name} />} title={r.name} meta={r.code} end={formatBDTShort(r.collected)} />;

function Inner() {
  const toast = useToast();
  const [tab, setTab] = useState("all");
  const [seg, setSeg] = useState("month");
  const [sw, setSw] = useState(true);
  const [modal, setModal] = useState(false);
  const [confirm, setConfirm] = useState<null | "ok" | "er" | "fail">(null);
  const [loadingBtn, setLoadingBtn] = useState(false);

  return (
    <main className="pg" style={{ margin: "0 auto", maxWidth: 1200 }}>
      <PageHeader title="Kosh UI gallery" sub="Dev only · production-এ 404 · সব ডেটা নমুনা"
        actions={<><Link className="bt" href="/dev/ui/sa">Super Admin shell</Link><Link className="bt" href="/dev/ui/ia">Institution shell</Link><ThemeToggle /></>} />

      <Sec title="Buttons">
        <Row>
          <Button variant="primary" icon="plus">Primary</Button>
          <Button>Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger" icon="ban">Void</Button>
          <Button variant="danger-solid">Deactivate</Button>
          <Button variant="success" icon="check">Approve</Button>
          <Button variant="primary" loading={loadingBtn} onClick={() => { setLoadingBtn(true); setTimeout(() => setLoadingBtn(false), 1500); }}>Save (click: loading)</Button>
          <Button disabled>Disabled</Button>
        </Row>
        <Row>
          <Button variant="primary" size="lg">Large 42px</Button>
          <Button size="sm">Small</Button>
          <ButtonLink href="/dev/ui" icon="download">Link button</ButtonLink>
          <IconButton icon="bell" label="Notifications" />
          <IconButton icon="more" label="More" small />
        </Row>
      </Sec>

      <Sec title="Chips · Avatars">
        <Row>
          <Chip tone="ok">Approved</Chip><Chip tone="wn">Pending</Chip><Chip tone="er">Rejected</Chip><Chip tone="nt">Void</Chip><Chip tone="pr">New</Chip>
          <Avatar name="Dhaka Management College" size="sm" /><Avatar name="Kamal Hossain" /><Avatar name="Super Admin" size="lg" />
        </Row>
      </Sec>

      <Sec title="KPI cards">
        <div className="row kpis">
          <Kpi label="Combined income" value={SAMPLE_TOTALS.collected} icon="up" sub={`${SAMPLE_INSTITUTIONS.length}টি প্রতিষ্ঠান`} />
          <Kpi label="Expenses" value={SAMPLE_TOTALS.expenses} icon="down" tone="er" />
          <Kpi label="Received (approved)" value={SAMPLE_TOTALS.sent} icon="send" tone="ok" />
          <Kpi label="Pending" value={SAMPLE_TOTALS.pending} icon="clock" tone="wn" sub="3 submissions" />
          <Kpi label="Available" value="1176000" icon="wallet" tone="pr" sub={`Remit করা যাবে ${formatBDT("931000")} (Pending বাদে)`} />
        </div>
        <div className="row kpis"><KpiSkeleton /><KpiSkeleton /></div>
      </Sec>

      <Sec title="Banners · messages">
        <Banner title="৩টি payment submission অনুমোদনের অপেক্ষায়" action={<Button variant="primary" size="sm">Review</Button>}>মোট {formatBDT(SAMPLE_TOTALS.pending)} — অনুমোদন না হওয়া পর্যন্ত প্রাপ্ত হিসেবে গোনা হবে না।</Banner>
        <Notice tone="ok">পেমেন্ট সংরক্ষিত হয়েছে · রসিদ DMC-2026-00412</Notice>
        <Notice tone="wn">এই মাসের ফি এখনো ধার্য হয়নি।</Notice>
        <Notice tone="er" action={<Button size="sm">আবার চেষ্টা</Button>}>ডেটা লোড করা যায়নি।</Notice>
      </Sec>

      <Sec title="Form fields">
        <Card pad>
          <div className="fgrid">
            <Field label="Student name" hint="সার্টিফিকেটে যেমন আছে"><Input placeholder="e.g. Rafiq Ahmed" /></Field>
            <Field label="Amount" required error="Remit করা যাবে সর্বোচ্চ ৳ 9,31,000 (Pending বাদে)"><MoneyInput defaultValue="1000000" /></Field>
            <Field label="Method"><Select defaultValue="cash"><option value="cash">Cash</option><option value="bkash">bKash</option><option value="bank">Bank</option></Select></Field>
            <Field label="Reference" optional><Input placeholder="TrxID / cheque no." /></Field>
            <Field label="Institution code" hint="বদলানো যায় না"><Input defaultValue="DMC-001" disabled /></Field>
            <Field label="Note" optional><Textarea placeholder="কোনো মন্তব্য থাকলে লিখুন" /></Field>
          </div>
          <div className="tr" style={{ marginTop: 8 }}><div><b>Email receipt</b><span className="hint">পেমেন্টের পর অভিভাবককে রসিদ পাঠান</span></div><Switch checked={sw} onChange={setSw} label="Email receipt" /></div>
        </Card>
      </Sec>

      <Sec title="Tabs · segmented">
        <Card clip>
          <Tabs label="Submission status" value={tab} onChange={setTab} items={[{ value: "all", label: "All", count: 24 }, { value: "pending", label: "Pending", count: 3 }, { value: "approved", label: "Approved", count: 19 }, { value: "rejected", label: "Rejected", count: 2 }]} />
          <div style={{ padding: 16 }}><Tabs variant="seg" label="Period" value={seg} onChange={setSeg} items={[{ value: "month", label: "This month" }, { value: "q", label: "Quarter" }, { value: "y", label: "Year" }]} /></div>
        </Card>
      </Sec>

      <Sec title="Table — ready (sticky header, tfoot from SQL totals, phone = list)">
        <Card clip>
          <CardHeader title="Institutions" sub="এই মাস" actions={<Button size="sm" icon="download">Export</Button>} />
          <div style={{ height: 12 }} />
          <DataTable caption="Institutions" columns={cols} rows={SAMPLE_INSTITUTIONS} rowKey={(r) => r.id} mobile={mobileRow} maxHeight={320}
            footer={["Total", formatBDTFixed(SAMPLE_TOTALS.collected), formatBDTFixed(SAMPLE_TOTALS.expenses), formatBDTFixed(SAMPLE_TOTALS.sent), ""]} />
          <Pagination page={2} pageCount={7} total={68} basePath="/dev/ui" />
        </Card>
      </Sec>
      <div className="gal-grid">
        <Sec title="Table — loading"><Card clip><DataTable caption="Loading" columns={cols} rows={[]} rowKey={(r) => r.id} state={{ kind: "loading", rows: 3 }} mobile={mobileRow} /></Card></Sec>
        <Sec title="Table — empty"><Card clip><DataTable caption="Empty" columns={cols} rows={[]} rowKey={(r) => r.id} state={{ kind: "empty", title: "এখনো কোনো প্রতিষ্ঠান নেই", hint: "প্রথম প্রতিষ্ঠান যোগ করুন", icon: "building", action: <Button variant="primary" icon="plus">Add institution</Button> }} /></Card></Sec>
        <Sec title="Table — error"><Card clip><DataTable caption="Error" columns={cols} rows={[]} rowKey={(r) => r.id} state={{ kind: "error", message: "তালিকা লোড করা যায়নি।", action: <Button size="sm" icon="retry">আবার চেষ্টা</Button> }} /></Card></Sec>
      </div>

      <Sec title="Overlays">
        <Row>
          <Button onClick={() => setModal(true)}>Open modal</Button>
          <Button variant="success" onClick={() => setConfirm("ok")}>Approve (confirm)</Button>
          <Button variant="danger" onClick={() => setConfirm("er")}>Void (confirm)</Button>
          <Button onClick={() => setConfirm("fail")}>Confirm that fails</Button>
          <Button onClick={() => toast.show({ tone: "ok", title: "Remittance approved", body: "PS-0148 · ৳ 1,20,000" })}>Toast ok</Button>
          <Button onClick={() => toast.show({ tone: "wn", title: "Pending বাদ দিয়ে হিসাব করা হয়েছে" })}>Toast warn</Button>
          <Button onClick={() => toast.show({ tone: "er", title: "সংরক্ষণ হয়নি", body: "নেটওয়ার্ক সমস্যা — আবার চেষ্টা করুন" })}>Toast error</Button>
          <Menu triggerClass="bt" triggerLabel="Actions" trigger={<>Actions <Icon name="chevdown" /></>} align="left">
            <button role="menuitem" type="button"><Icon name="report" />View receipt</button>
            <button role="menuitem" type="button"><Icon name="download" />Download PDF</button>
            <hr /><button role="menuitem" type="button" className="danger"><Icon name="ban" />Void payment</button>
          </Menu>
          <Menu triggerClass="bt" triggerLabel="Theme" trigger={<>Theme <Icon name="chevdown" /></>}><ThemeChoices /></Menu>
        </Row>
      </Sec>

      <Sec title="Empty state · skeleton">
        <div className="gal-grid">
          <Card><EmptyState icon="send" title="কোনো submission নেই" hint="প্রতিষ্ঠান টাকা পাঠালে এখানে দেখা যাবে।" /></Card>
          <Card pad style={{ display: "flex", flexDirection: "column", gap: 10 }}><Skeleton w="40%" h={16} /><Skeleton h={12} /><Skeleton w="80%" h={12} /><Skeleton h={120} r={10} /></Card>
        </div>
      </Sec>

      <Modal open={modal} onClose={() => setModal(false)} title="Record expense" description="DMC-001 · আজ" icon="down" tone="pr"
        footer={<><Button onClick={() => setModal(false)}>বাতিল</Button><Button variant="primary" onClick={() => setModal(false)}>Save</Button></>}>
        <Field label="Amount" required hint={`খরচ করা যাবে ${formatBDT("931000")} (Pending বাদে)`}><MoneyInput placeholder="0" /></Field>
        <Field label="Category"><Select><option>Salary</option><option>Utilities</option></Select></Field>
        <Field label="Note" optional><Textarea /></Field>
      </Modal>
      <ConfirmDialog open={confirm !== null} onClose={() => setConfirm(null)}
        tone={confirm === "er" ? "er" : confirm === "ok" ? "ok" : "pr"}
        title={confirm === "er" ? "Void this payment?" : confirm === "ok" ? "Approve PS-0148?" : "Try an action that fails"}
        description={confirm === "er" ? "রসিদ DMC-2026-00412 · ৳ 4,500. Void করা পেমেন্ট মোছা হয় না, রিপোর্টে void হিসেবে থাকে।" : confirm === "ok" ? "DMC-001 থেকে ৳ 1,20,000 প্রাপ্ত হিসেবে গোনা হবে।" : "সার্ভার ত্রুটি ফেরত দিলে dialog খোলা থাকে।"}
        confirmLabel={confirm === "er" ? "Void payment" : confirm === "ok" ? "Approve" : "Run"}
        onConfirm={() => new Promise<string | void>((res) => setTimeout(() => res(confirm === "fail" ? "Available balance যথেষ্ট নয়।" : undefined), 900))}>
        {confirm === "er" ? <Field label="কারণ" required><Textarea placeholder="কেন void করছেন?" /></Field> : null}
      </ConfirmDialog>
    </main>
  );
}

export function Gallery() {
  return <ToastProvider><Inner /></ToastProvider>;
}
