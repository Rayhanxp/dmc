"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { submitRemittance, type FinanceResult } from "@/actions/finance";
import { Button } from "@/components/ui/button";
import { Field, Input, MoneyInput, Select, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { compareMoney, formatBDTFixed } from "@/lib/money";
import { PAYMENT_METHODS } from "@/lib/payment-methods";

/**
 * New payment to the owner. The request id is made once per form and sent with every retry, so a double click records
 * one submission; it changes only after a success. The cap (Available − Pending) is checked again in SQL under a lock.
 */
export function SubmitForm({ cap, today, requestId }: { cap: string; today: string; requestId: string }) {
  const t = useTranslations("submissions.form");
  const tm = useTranslations("collect.method");
  const tc = useTranslations("common");
  const toast = useToast();
  const router = useRouter();
  const empty = { amount: "", method: "", paidOn: today, reference: "", note: "" };
  const [f, setF] = useState(empty);
  const [rid, setRid] = useState(requestId);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<FinanceResult>({});
  const none = compareMoney(cap, 0) <= 0;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  async function submit() {
    if (busy) return;
    setBusy(true); setRes({});
    try {
      const r = await submitRemittance({ ...f, requestId: rid });
      if (r.error) { setRes(r); return; }
      if (r.ok) toast.show({ tone: "ok", title: r.ok });
      setF(empty); setRid(crypto.randomUUID());
      router.refresh();
    } catch (e) {
      console.error(e);
      setRes({ error: tc("genericError") as FinanceResult["error"] });
    } finally { setBusy(false); }
  }

  return (
    <form noValidate className="cd sb-form stack16" aria-labelledby="sb-new" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div><h2 className="ch1" id="sb-new">{t("title")}</h2><p className="hint">{t("sub")}</p></div>
      {none && <Notice tone="wn">{t("nothing")}</Notice>}
      {res.error && <Notice tone="er">{res.error}</Notice>}
      <Field label={t("amount")} required error={res.fields?.amount} hint={t("capHint", { cap: formatBDTFixed(cap) })}>
        <MoneyInput value={f.amount} onChange={set("amount")} disabled={none} />
      </Field>
      {!none && <button type="button" className="lnk sb-full" onClick={() => setF((s) => ({ ...s, amount: cap }))}>{t("useFull", { cap: formatBDTFixed(cap) })}</button>}
      <div className="fe-2">
        <Field label={t("paidOn")} required error={res.fields?.paidOn}>
          <Input type="date" value={f.paidOn} max={today} onChange={set("paidOn")} />
        </Field>
        <Field label={t("method")} required error={res.fields?.method}>
          <Select value={f.method} onChange={set("method")}>
            <option value="">{t("pickMethod")}</option>
            {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{tm(m)}</option>)}
          </Select>
        </Field>
      </div>
      <Field label={t("reference")} optional error={res.fields?.reference} hint={t("referenceHint")}>
        <Input value={f.reference} onChange={set("reference")} maxLength={60} autoComplete="off" />
      </Field>
      <Field label={t("note")} optional error={res.fields?.note}>
        <Textarea value={f.note} onChange={set("note")} maxLength={300} rows={2} />
      </Field>
      <div className="tx"><Icon name="info" /><span>{t("rule")}</span></div>
      <Button type="submit" variant="primary" icon="send" loading={busy} disabled={none} block>{t("submit")}</Button>
    </form>
  );
}
