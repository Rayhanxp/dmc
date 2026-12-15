"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { chargeClassFee, type ChargePreview, type ChargeResult } from "@/actions/classes";
import { Button } from "@/components/ui/button";
import { Field, MoneyInput, Select } from "@/components/ui/field";
import { Notice } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { className, feeName } from "@/components/school/class-name";
import { formatMonth } from "@/i18n/format";
import type { Locale } from "@/i18n/config";
import { formatBDTFixed } from "@/lib/money";
import type { ClassOption, FeeOption } from "@/lib/students-data";
import type { Months } from "./student-dialogs";

/**
 * Charge a one-time fee (exam, form fill-up …) to every ACTIVE student of a class, optionally one section.
 * Two steps: Preview (SQL counts the students and the total, writes nothing) → Confirm (SQL charges; idempotent per
 * student / category / month, audited). Admission-only and monthly categories are not offered (SQL refuses them too).
 * Months: this month … +11 (a past month is never touched).
 */
/** Dev previews only (`/dev/ui/ia-students?v=charge`): open with these values and this preview already shown. */
export type ChargeSample = { classId: string; section: string; feeTypeId: string; month: string; amount: string; preview: ChargePreview };

export function ChargeClassButton({ classes, feeTypes, sections, months, defaultClass, sample }: {
  classes: ClassOption[]; feeTypes: FeeOption[]; sections: string[]; months: Months; defaultClass?: string; sample?: ChargeSample;
}) {
  const t = useTranslations("students.charge");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const toast = useToast();
  const router = useRouter();
  const options = feeTypes.filter((f) => f.frequency === "one_time" && !f.admissionOnly);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<ChargeResult>({});
  const [preview, setPreview] = useState<ChargePreview | null>(null);
  const [v, setV] = useState({ classId: "", section: "", feeTypeId: "", month: months.this.slice(0, 7), amount: "" });
  const monthOptions = Array.from({ length: 12 }, (_, i) => {
    const [y, m] = months.this.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + i, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  });
  /** The class's default for the category (Settings → Classes), else the category default. */
  const defaultAmount = (classId: string, feeTypeId: string) =>
    classes.find((c) => c.id === classId)?.fees.find((x) => x.feeTypeId === feeTypeId)?.amount ?? options.find((x) => x.id === feeTypeId)?.amount ?? "";
  // Any change makes the old preview wrong: drop it, so Confirm is only possible on what was previewed.
  const set = (p: Partial<typeof v>) => {
    const next = { ...v, ...p };
    if (("classId" in p || "feeTypeId" in p) && !("amount" in p)) next.amount = defaultAmount(next.classId, next.feeTypeId);
    setV(next); setPreview(null); setRes({});
  };
  const show = () => {
    const cls = defaultClass && classes.some((c) => c.id === defaultClass) ? defaultClass : "";
    setV(sample ? { classId: sample.classId, section: sample.section, feeTypeId: sample.feeTypeId, month: sample.month, amount: sample.amount }
      : { classId: cls, section: "", feeTypeId: "", month: months.this.slice(0, 7), amount: "" });
    setPreview(sample?.preview ?? null); setRes({}); setOpen(true);
  };
  const call = async (confirm: boolean) => {
    setBusy(true); setRes({});
    try {
      const r = await chargeClassFee({ ...v, section: v.section || undefined, confirm });
      if (r.error) { setRes(r); return; }
      if (!confirm) { setPreview(r.preview ?? null); return; }
      if (r.ok) toast.show({ tone: "ok", title: r.ok });
      router.refresh();
      setOpen(false);
    } catch (e) {
      console.error(e);
      setRes({ error: tc("genericError") as ChargeResult["error"] });
    } finally { setBusy(false); }
  };
  const f = res.fields ?? {};
  const fee = options.find((x) => x.id === v.feeTypeId);
  const cls = classes.find((c) => c.id === v.classId);
  const month = formatMonth(v.month, locale);
  const isNow = v.month === months.this.slice(0, 7);
  const formId = "charge-class";
  return (
    <>
      <Button icon="receipt" onClick={show} aria-haspopup="dialog">{t("button")}</Button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} busy={busy} title={t("title")} description={t("sub")}
        footer={<>
          <Button onClick={() => setOpen(false)} disabled={busy}>{tc("cancel")}</Button>
          {preview && preview.new > 0
            ? <Button variant="primary" loading={busy} onClick={() => void call(true)}>{t("confirm", { n: preview.new })}</Button>
            : <Button variant="primary" type="submit" form={formId} loading={busy} disabled={!v.classId || !v.feeTypeId}>{t("preview")}</Button>}
        </>}>
        <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); void call(false); }} className="stack16">
          {res.error && <Notice tone="er">{res.error}</Notice>}
          {options.length === 0 && <Notice tone="wn">{t("noCategories")}</Notice>}
          <div className="frow">
            <Field label={t("class")} required error={f.classId}>
              <Select value={v.classId} onChange={(e) => set({ classId: e.target.value })}>
                <option value="">{t("pickClass")}</option>
                {classes.map((c) => <option key={c.id} value={c.id}>{className(c, locale)}</option>)}
              </Select>
            </Field>
            <Field label={t("section")} optional error={f.section}>
              <Select value={v.section} onChange={(e) => set({ section: e.target.value })}>
                <option value="">{t("allSections")}</option>
                {sections.map((s) => <option key={s} value={s}>{s}</option>)}
              </Select>
            </Field>
          </div>
          <Field label={t("category")} required error={f.feeTypeId} hint={t("categoryHint")}>
            <Select value={v.feeTypeId} onChange={(e) => set({ feeTypeId: e.target.value })}>
              <option value="">{t("pickCategory")}</option>
              {options.map((x) => <option key={x.id} value={x.id}>{feeName(x, locale)}</option>)}
            </Select>
          </Field>
          <div className="frow">
            <Field label={t("month")} required error={f.month}>
              <Select value={v.month} onChange={(e) => set({ month: e.target.value })}>
                {monthOptions.map((m) => <option key={m} value={m}>{formatMonth(m, locale)}</option>)}
              </Select>
            </Field>
            <Field label={t("amount")} required error={f.amount} hint={t("amountHint")}>
              <MoneyInput value={v.amount} onChange={(e) => set({ amount: e.target.value })} maxLength={11} />
            </Field>
          </div>
          {preview && (
            <div className="cd pad" aria-live="polite">
              <div className="lb">{t("previewTitle", { cls: cls ? className(cls, locale) : "", section: v.section || t("allSectionsShort"), fee: fee ? feeName(fee, locale) : "", month })}</div>
              <dl className="dl">
                <dt>{t("pStudents")}</dt><dd className="num">{preview.students}</dd>
                {preview.already > 0 && <><dt>{t("pAlready")}</dt><dd className="num">{preview.already}</dd></>}
                {preview.cancelled > 0 && <><dt>{t("pCancelled")}</dt><dd className="num">{preview.cancelled}</dd></>}
                <dt><b>{t("pNew")}</b></dt><dd className="num"><b>{preview.new}</b></dd>
                <dt>{t("pAmount")}</dt><dd className="num nw">{formatBDTFixed(preview.amount)}</dd>
                <dt><b>{t("pTotal")}</b></dt><dd className="num nw"><b>{formatBDTFixed(preview.total)}</b></dd>
              </dl>
              {preview.new === 0 && <p className="hint">{preview.students === 0 ? t("pNoStudents") : t("pNothing")}</p>}
            </div>
          )}
          <div className="infob" role="note"><Icon name="info" /><span>{isNow ? t("noteNow", { month }) : t("noteLater", { month })} {t("noteRules")}</span></div>
        </form>
      </Modal>
    </>
  );
}
