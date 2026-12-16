"use client";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { addOpeningBalance, backfillFee, previewBackfill, waiveObligation, type BackfillPreview } from "@/actions/students";
import { Button } from "@/components/ui/button";
import { Field, Input, MoneyInput, Select, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import { feeName } from "@/components/school/class-name";
import { formatDate, formatMonth } from "@/i18n/format";
import type { Locale } from "@/i18n/config";
import { formatBDTFixed } from "@/lib/money";
import type { FeeOption } from "@/lib/students-data";
import { useSave, type Months, type Who } from "./use-save";

// Dues dialogs (022b): create past months from the admission month (preview → confirm), one "Previous balance",
// waive a month with a written reason. SQL decides every month and total; the dialog only shows SQL's preview and sends
// back its total, so nothing is ever created that the admin did not see.

const ym = (d: string) => d.slice(0, 7);
/** "2026-01" … "2026-05" (inclusive), oldest first. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) { out.push(`${y}-${String(m).padStart(2, "0")}`); m++; if (m > 12) { m = 1; y++; } }
  return out;
}

export type DueWho = Who & { admittedOn: string; admissionMonth: string };

// ───────────────────────── past months (backfill) ─────────────────────────

/**
 * Pick a category and a first month (admission month by default) → SQL preview → "Confirm and create N months".
 * Mounted only while open (fresh state each time).
 */
export function BackfillDialog({ student, feeTypes, months, onClose, fee, sample }: {
  student: DueWho; feeTypes: FeeOption[]; months: Months; onClose?: () => void; /** preselected (admission fee) */ fee?: string;
  /** dev previews only: show this preview instead of asking SQL */ sample?: BackfillPreview;
}) {
  const t = useTranslations("students.backfill");
  const tf = useTranslations("school.fees");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const { busy, res, setRes, run } = useSave();
  const [feeId, setFeeId] = useState(fee ?? "");
  const [month, setMonth] = useState(ym(sample?.startsOn ?? student.admissionMonth));
  const close = () => onClose?.();
  // Dev previews render this open from the server; open it only once mounted (the modal is client-only).
  const [mounted, setMounted] = useState(!sample);
  useEffect(() => setMounted(true), []);
  const [preview, setPreview] = useState<BackfillPreview | null>(sample ?? null);
  const [checking, setChecking] = useState(false);
  const type = feeTypes.find((x) => x.id === feeId);
  const options = monthsBetween(ym(student.admissionMonth), ym(months.this));
  // Opened from "add admission fee": preview straight away (the month can only be the admission month).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (fee && !sample) void check(fee, ym(student.admissionMonth)); }, []);

  async function check(id = feeId, m = month) {
    setChecking(true); setRes({}); setPreview(null);
    try {
      const r = await previewBackfill({ id: student.id, feeTypeId: id, month: m });
      if (r.error) setRes(r); else setPreview(r.preview ?? null);
    } finally { setChecking(false); }
  }
  const confirm = async () => {
    if (!preview) return;
    if (await run(() => backfillFee({ id: student.id, feeTypeId: feeId, month, total: preview.total }))) close();
  };
  const name = preview ? feeName(preview, locale) : type ? feeName(type, locale) : "";
  const reset = () => setPreview(null);
  if (!mounted) return null;
  return (
    <Modal open onClose={() => !busy && close()} busy={busy} wide title={t("title")}
      description={t("sub", { name: student.name, date: formatDate(`${student.admittedOn}T12:00:00+06:00`, locale) })}
      footer={<>
        <Button onClick={close} disabled={busy}>{tc("cancel")}</Button>
        {preview ? <Button variant="primary" onClick={() => void confirm()} loading={busy} disabled={preview.count === 0}>{t("confirm", { count: preview.count })}</Button>
          : <Button variant="primary" onClick={() => void check()} loading={checking} disabled={!feeId}>{t("check")}</Button>}
      </>}>
      <div className="stack16">
        {res.error && <Notice tone="er">{res.error}</Notice>}
        <div className="frow">
          <Field label={t("category")} required error={res.fields?.feeTypeId}>
            <Select value={feeId} disabled={!!fee || busy} onChange={(e) => { setFeeId(e.target.value); reset(); }}>
              <option value="">{t("pick")}</option>
              {feeTypes.map((x) => <option key={x.id} value={x.id}>{feeName(x, locale)} · {x.frequency === "monthly" ? tf("monthly") : tf("oneTime")}</option>)}
            </Select>
          </Field>
          <Field label={t("from")} required error={res.fields?.month} hint={t("fromHint", { month: formatMonth(ym(student.admissionMonth), locale) })}>
            <Select value={month} disabled={!!type?.admissionOnly || busy} onChange={(e) => { setMonth(e.target.value); reset(); }}>
              {options.map((m) => <option key={m} value={m}>{formatMonth(m, locale)}</option>)}
            </Select>
          </Field>
        </div>
        {preview && (
          <div className="cd bf-prev" aria-live="polite">
            <div className="hd"><span className="ch1">{name}</span><span className="hint num">{t("perItem", { amount: formatBDTFixed(preview.amount) })}</span></div>
            <ul className="plain bf-list">
              {preview.months.map((m) => (
                <li key={m} className="kv2"><span>{formatMonth(ym(m), locale)}{ym(m) === ym(months.this) ? ` · ${t("thisMonth")}` : ""}</span><b className="num">{formatBDTFixed(preview.amount)}</b></li>
              ))}
            </ul>
            <div className="kv2 bf-total"><span className="num">{t("formula", { count: preview.count, amount: formatBDTFixed(preview.amount) })}</span><b className="num">{formatBDTFixed(preview.total)}</b></div>
            {preview.frequency === "monthly" && <p className="hint pad-x">{preview.continues ? t("continues", { month: formatMonth(ym(months.next), locale) })
              : preview.endMonth ? t("endsAt", { month: formatMonth(ym(preview.endMonth), locale) }) : null}</p>}
          </div>
        )}
        <div className="tx"><Icon name="warn" /><span>{t("warn")}</span></div>
      </div>
    </Modal>
  );
}

// ───────────────────────── previous balance ─────────────────────────

/** Mounted only while open. */
export function OpeningBalanceDialog({ student, onClose }: { student: DueWho; onClose: () => void }) {
  const t = useTranslations("students.opening");
  const tc = useTranslations("common");
  const { busy, res, run } = useSave();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const formId = `opening-${student.id}`;
  const submit = async () => { if (await run(() => addOpeningBalance({ id: student.id, amount, note }))) onClose(); };
  return (
    <Modal open onClose={() => !busy && onClose()} busy={busy} title={t("title")} description={t("sub", { name: student.name })} initialFocus={`#${formId}-amt`}
      footer={<><Button onClick={onClose} disabled={busy}>{tc("cancel")}</Button>
        <Button variant="primary" type="submit" form={formId} loading={busy}>{t("save")}</Button></>}>
      <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} className="stack16">
        {res.error && <Notice tone="er">{res.error}</Notice>}
        <div className="infob" role="note"><Icon name="info" /><span>{t("when")}</span></div>
        <Field label={t("amount")} required error={res.fields?.amount} id={`${formId}-amt`}>
          <MoneyInput value={amount} onChange={(e) => setAmount(e.target.value)} maxLength={11} />
        </Field>
        <Field label={t("note")} required error={res.fields?.note} hint={t("noteHint")}>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={2} />
        </Field>
        <div className="tx"><Icon name="warn" /><span>{t("warn")}</span></div>
      </form>
    </Modal>
  );
}

// ───────────────────────── waiver ─────────────────────────

/** Waive what is still unpaid on one month/item. Small button in "What is due". */
export function WaiveButton({ studentId, item }: { studentId: string; item: { id: string; label: string; outstanding: string } }) {
  const t = useTranslations("students.waive");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { busy, res, setRes, run } = useSave();
  const formId = `waive-${item.id}`;
  const submit = async () => { if (await run(() => waiveObligation({ id: studentId, obligationId: item.id, reason }))) setOpen(false); };
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => { setReason(""); setRes({}); setOpen(true); }} aria-haspopup="dialog" aria-label={t("aria", { item: item.label })}>{t("button")}</Button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} busy={busy} icon="warn" tone="wn" title={t("title", { item: item.label })}
        description={t("sub", { amount: formatBDTFixed(item.outstanding) })} initialFocus={`#${formId}-r`}
        footer={<><Button onClick={() => setOpen(false)} disabled={busy}>{tc("cancel")}</Button>
          <Button variant="primary" type="submit" form={formId} loading={busy}>{t("confirm", { amount: formatBDTFixed(item.outstanding) })}</Button></>}>
        <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} className="stack16">
          {res.error && <Notice tone="er">{res.error}</Notice>}
          <Field label={t("reason")} required error={res.fields?.reason} hint={t("reasonHint")} id={`${formId}-r`}>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoComplete="off" />
          </Field>
          <div className="tx"><Icon name="info" /><span>{t("note")}</span></div>
        </form>
      </Modal>
    </>
  );
}

