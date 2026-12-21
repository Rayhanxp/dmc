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
import { formatMonth } from "@/i18n/format";
import type { Locale } from "@/i18n/config";
import type { TagRoom } from "@/lib/settlement-data";

const ym = (d: string) => d.slice(0, 7);
/** The month of `m` shifted by n (YYYY-MM, no Date math across time zones). */
const shift = (m: string, n: number) => {
  const i = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1 + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
};

/**
 * New payment to the owner. The request id is made once per form and sent with every retry, so a double click records
 * one submission; it changes only after a success. The cap (Available − Pending) is checked again in SQL under a lock.
 */
export function SubmitForm({ cap, today, requestId, room, locale }: { cap: string; today: string; requestId: string; room: TagRoom[]; locale: Locale }) {
  const t = useTranslations("submissions.form");
  const tm = useTranslations("collect.method");
  const tc = useTranslations("common");
  const toast = useToast();
  const router = useRouter();
  const empty = { amount: "", method: "", paidOn: today, forMonth: ym(today), reference: "", note: "" };
  const [f, setF] = useState(empty);
  const [rid, setRid] = useState(requestId);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<FinanceResult>({});
  const none = compareMoney(cap, 0) <= 0;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  // 6f month tag: which month's income this is for. Default = the month of "paid on"; an earlier month may be chosen,
  // never a later one. Moving "paid on" keeps the choice unless it would now be later than the paid month.
  const [tagTouched, setTagTouched] = useState(false);
  const paidMonth = /^\d{4}-\d{2}-\d{2}$/.test(f.paidOn) ? ym(f.paidOn) : ym(today);
  const options = Array.from({ length: room.length || 24 }, (_, i) => shift(paidMonth, -i));
  const setPaidOn = (e: { target: { value: string } }) => {
    const v = e.target.value;
    setF((s) => {
      const pm = /^\d{4}-\d{2}-\d{2}$/.test(v) ? ym(v) : s.forMonth;
      return { ...s, paidOn: v, forMonth: !tagTouched || s.forMonth > pm ? pm : s.forMonth };
    });
  };
  const roomOf = room.find((r) => r.month === f.forMonth);
  // Not binding: only a warning. The overall cap is the hard limit (checked again in SQL).
  const over = !!roomOf && f.amount !== "" && compareMoney(f.amount, roomOf.room) > 0 && compareMoney(f.amount, 0) > 0;

  async function submit() {
    if (busy) return;
    setBusy(true); setRes({});
    try {
      const r = await submitRemittance({ ...f, requestId: rid });
      if (r.error) { setRes(r); return; }
      if (r.ok) toast.show({ tone: "ok", title: r.ok });
      setF(empty); setTagTouched(false); setRid(crypto.randomUUID());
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
          <Input type="date" value={f.paidOn} max={today} onChange={setPaidOn} />
        </Field>
        <Field label={t("method")} required error={res.fields?.method}>
          <Select value={f.method} onChange={set("method")}>
            <option value="">{t("pickMethod")}</option>
            {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{tm(m)}</option>)}
          </Select>
        </Field>
      </div>
      <Field label={t("forMonth")} required error={res.fields?.forMonth}
        hint={roomOf ? t("forMonthRoom", { month: formatMonth(f.forMonth, locale), net: formatBDTFixed(roomOf.net), sent: formatBDTFixed(roomOf.tagged),
          pending: formatBDTFixed(roomOf.pendingTagged), room: formatBDTFixed(roomOf.room) }) : t("forMonthHint")}>
        <Select value={f.forMonth} onChange={(e) => { setTagTouched(true); set("forMonth")(e); }}>
          {options.map((m) => <option key={m} value={m}>{formatMonth(m, locale)}</option>)}
        </Select>
      </Field>
      {over && roomOf && <p className="sf-warn" role="status"><Icon name="info" aria-hidden />
        {t("forMonthOver", { month: formatMonth(f.forMonth, locale), room: formatBDTFixed(roomOf.room) })}</p>}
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
