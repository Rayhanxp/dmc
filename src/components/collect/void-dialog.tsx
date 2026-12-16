"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { voidPayment, type PaymentResult } from "@/actions/payments";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { formatBDTFixed } from "@/lib/money";

/**
 * Void a payment with a written reason (10–300 characters). void_payment (023) keeps the payment and its allocations,
 * marks it voided and audits it; the months it paid become due again because balances count confirmed payments only.
 */
export function VoidButton({ payment }: { payment: { id: string; receiptNo: string; amount: string } }) {
  const t = useTranslations("collect.void");
  const tc = useTranslations("common");
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<PaymentResult>({});
  const short = reason.trim().length < 10;

  async function submit() {
    if (busy) return;
    setBusy(true); setRes({});
    try {
      const r = await voidPayment({ id: payment.id, reason: reason.trim() });
      if (r.error) { setRes(r); return; }
      if (r.ok) toast.show({ tone: "ok", title: r.ok });
      setOpen(false);
      router.refresh();
    } catch (e) {
      console.error(e);
      setRes({ error: tc("genericError") as PaymentResult["error"] });
    } finally { setBusy(false); }
  }

  return (
    <>
      <Button variant="danger" icon="ban" onClick={() => { setReason(""); setRes({}); setOpen(true); }} aria-haspopup="dialog">{t("button")}</Button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} busy={busy} icon="warn" tone="er"
        title={t("title", { receipt: payment.receiptNo })} description={t("sub", { amount: formatBDTFixed(payment.amount) })} initialFocus="#void-reason"
        footer={<><Button onClick={() => setOpen(false)} disabled={busy}>{tc("cancel")}</Button>
          <Button variant="danger-solid" type="submit" form="void-form" loading={busy} disabled={short}>{t("confirm")}</Button></>}>
        <form id="void-form" noValidate onSubmit={(e) => { e.preventDefault(); if (!short) void submit(); }} className="stack16">
          {res.error && <Notice tone="er">{res.error}</Notice>}
          <Field label={t("reason")} required error={res.fields?.reason} hint={t("reasonHint", { n: reason.trim().length })} id="void-reason">
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={3} autoComplete="off" />
          </Field>
          <div className="tx"><Icon name="info" /><span>{t("note")}</span></div>
        </form>
      </Modal>
    </>
  );
}
