"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { previewClassWaiver, waiveClass, type ClassWaiverPreview, type DuesResult } from "@/actions/dues";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Field, Select, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { className, feeName } from "@/components/school/class-name";
import type { Locale } from "@/i18n/config";
import { formatMonth } from "@/i18n/format";
import { formatBDTFixed } from "@/lib/money";
import type { StudentStatus } from "@/lib/validators/students";

// Class-wide waiver (024): class (+ section), one fee category, a month range → SQL preview (students, months, items,
// total, part-paid and already-settled months, the students) → a written reason ≥ 10 characters and an explicit
// confirm. The confirm sends back the preview's total and one request id: SQL refuses it if anything changed, and a
// repeat (double click, retry) returns the first result instead of waiving twice. Nothing is ever deleted.

export type WaiverFee = { id: string; name: string; nameBn: string | null; frequency: "monthly" | "one_time" };
type Cls = { id: string; name: string; name_bn: string | null };
type Form = { classId: string; section: string; feeTypeId: string; from: string; to: string };
/** Dev previews only: open with this form and preview. */
export type WaiverSample = { form: Form; preview: ClassWaiverPreview; reason?: string };

const TONE: Record<StudentStatus, "ok" | "nt" | "pr"> = { active: "ok", inactive: "nt", graduated: "pr" };

export function ClassWaiverButton({ classes, sections, feeTypes, months, defaultClass, sample }: {
  classes: Cls[]; sections: string[]; feeTypes: WaiverFee[]; /** "YYYY-MM", newest first */ months: string[]; defaultClass?: string; sample?: WaiverSample;
}) {
  const t = useTranslations("dues.waiver");
  const ts = useTranslations("students.status");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const toast = useToast();
  const router = useRouter();
  const now = months[0];
  const blank: Form = { classId: "", section: "", feeTypeId: "", from: now, to: now };
  const [open, setOpen] = useState(false);
  // Dev previews open it with a sample once mounted (the modal is client-only).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (sample) setOpen(true); }, []);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<DuesResult>({});
  const [v, setV] = useState<Form>(sample?.form ?? blank);
  const [preview, setPreview] = useState<ClassWaiverPreview | null>(sample?.preview ?? null);
  const [reason, setReason] = useState(sample?.reason ?? "");
  const [sure, setSure] = useState(false);
  // One request id per preview: a retry of the same confirm is answered with the first result (never waived twice).
  const [requestId, setRequestId] = useState("");

  const set = (p: Partial<Form>) => { setV({ ...v, ...p }); setPreview(null); setSure(false); setRes({}); };
  const show = () => {
    setV({ ...blank, classId: defaultClass && classes.some((c) => c.id === defaultClass) ? defaultClass : "" });
    setPreview(null); setReason(""); setSure(false); setRes({}); setOpen(true);
  };
  const input = () => ({ classId: v.classId, section: v.section || undefined, feeTypeId: v.feeTypeId, from: v.from, to: v.to });
  const fail = (e: unknown) => { console.error(e); setRes({ error: tc("genericError") as DuesResult["error"] }); };

  async function check() {
    setBusy(true); setRes({}); setPreview(null); setSure(false);
    try {
      const r = await previewClassWaiver(input());
      if (r.error) { setRes(r); return; }
      setPreview(r.preview ?? null); setRequestId(crypto.randomUUID());
    } catch (e) { fail(e); } finally { setBusy(false); }
  }
  async function confirm() {
    if (!preview) return;
    setBusy(true); setRes({});
    try {
      const r = await waiveClass({ ...input(), reason, total: preview.total, requestId });
      if (r.error) {
        setRes(r);
        // The dues changed since the preview: show the new preview (new request id) instead of the stale one.
        if (r.stale) setPreview(null);
        return;
      }
      if (r.ok) toast.show({ tone: "ok", title: r.ok });
      router.refresh();
      setOpen(false);
    } catch (e) { fail(e); } finally { setBusy(false); }
  }

  const f = res.fields ?? {};
  const fromIdx = months.indexOf(v.from);
  const toOptions = fromIdx >= 0 ? months.slice(0, fromIdx + 1) : months;
  const longReason = reason.trim().length >= 10;
  const can = !!preview && preview.items > 0 && longReason && sure;
  const range = preview ? (preview.from === preview.to ? formatMonth(preview.from.slice(0, 7), locale)
    : t("range", { from: formatMonth(preview.from.slice(0, 7), locale), to: formatMonth(preview.to.slice(0, 7), locale) })) : "";
  const formId = "class-waiver";
  return (
    <>
      <Button icon="ban" onClick={show} aria-haspopup="dialog">{t("button")}</Button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} busy={busy} wide drawer icon="warn" tone="wn" title={t("title")} description={t("sub")}
        footer={<>
          <Button onClick={() => setOpen(false)} disabled={busy}>{tc("cancel")}</Button>
          {preview && preview.items > 0
            ? <Button variant="primary" loading={busy} disabled={!can} onClick={() => void confirm()}>
                {t("confirm", { total: formatBDTFixed(preview.total), students: preview.students })}</Button>
            : <Button variant="primary" type="submit" form={formId} loading={busy} disabled={!v.classId || !v.feeTypeId}>{t("check")}</Button>}
        </>}>
        <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); void check(); }} className="stack16">
          {res.error && <Notice tone="er">{res.error}</Notice>}
          <div className="frow">
            <Field label={t("class")} required error={f.classId}>
              <Select value={v.classId} onChange={(e) => set({ classId: e.target.value })} disabled={busy}>
                <option value="">{t("pickClass")}</option>
                {classes.map((c) => <option key={c.id} value={c.id}>{className(c, locale)}</option>)}
              </Select>
            </Field>
            <Field label={t("section")} optional error={f.section}>
              <Select value={v.section} onChange={(e) => set({ section: e.target.value })} disabled={busy}>
                <option value="">{t("allSections")}</option>
                {sections.map((s) => <option key={s} value={s}>{s}</option>)}
              </Select>
            </Field>
          </div>
          <Field label={t("category")} required error={f.feeTypeId}>
            <Select value={v.feeTypeId} onChange={(e) => set({ feeTypeId: e.target.value })} disabled={busy}>
              <option value="">{t("pickCategory")}</option>
              {feeTypes.map((x) => <option key={x.id} value={x.id}>{feeName(x, locale)}</option>)}
            </Select>
          </Field>
          <div className="frow">
            <Field label={t("from")} required error={f.from}>
              <Select value={v.from} onChange={(e) => {
                const from = e.target.value;
                set({ from, to: months.indexOf(v.to) > months.indexOf(from) ? from : v.to });
              }} disabled={busy}>
                {months.map((m) => <option key={m} value={m}>{formatMonth(m, locale)}</option>)}
              </Select>
            </Field>
            <Field label={t("to")} required error={f.to}>
              <Select value={v.to} onChange={(e) => set({ to: e.target.value })} disabled={busy}>
                {toOptions.map((m) => <option key={m} value={m}>{formatMonth(m, locale)}</option>)}
              </Select>
            </Field>
          </div>

          {preview && (
            <div className="cd bf-prev" aria-live="polite">
              <div className="hd"><span className="ch1">{t("previewTitle", { cls: preview.className, section: preview.section ?? t("allSectionsShort"), fee: preview.fee })}</span>
                <span className="hint">{range}</span></div>
              {preview.items === 0 ? <p className="pad hint">{preview.skippedPaid > 0 ? t("allSettled") : t("nothing")}</p> : <>
                <dl className="dl pad-x">
                  <dt>{t("pStudents")}</dt><dd className="num">{preview.students}</dd>
                  <dt>{t("pMonths")}</dt><dd className="num">{preview.months}</dd>
                  <dt>{t("pItems")}</dt><dd className="num">{preview.items}</dd>
                  {preview.partPaid > 0 && <><dt>{t("pPartPaid")}</dt><dd className="num">{preview.partPaid}</dd></>}
                  {preview.skippedPaid > 0 && <><dt>{t("pSkipped")}</dt><dd className="num">{preview.skippedPaid}</dd></>}
                </dl>
                <ul className="plain bf-list" aria-label={t("listAria")}>
                  {preview.rows.map((r) => (
                    <li key={r.id} className="kv2">
                      <span>{r.name} <span className="hint num">{[r.code, r.section, r.roll ? t("roll", { r: r.roll }) : null].filter(Boolean).join(" · ")}</span>
                        {r.status !== "active" && <> <Chip tone={TONE[r.status]}>{ts(r.status)}</Chip></>}</span>
                      <span className="kv-end"><span className="hint">{t("monthsN", { count: r.months })}</span><b className="num nw">{formatBDTFixed(r.amount)}</b></span>
                    </li>
                  ))}
                </ul>
                {preview.rowsMore && <p className="hint pad-x">{t("rowsMore", { n: preview.rows.length })}</p>}
                <div className="kv2 bf-total"><span>{t("pTotal")}</span><b className="num">{formatBDTFixed(preview.total)}</b></div>
              </>}
            </div>
          )}

          {preview && preview.items > 0 && <>
            <Field label={t("reason")} required error={f.reason} hint={t("reasonHint", { n: reason.trim().length })}>
              <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={2} disabled={busy} />
            </Field>
            <label className="cw-sure"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} disabled={busy} />
              <span>{t("sure", { items: preview.items, total: formatBDTFixed(preview.total) })}</span></label>
          </>}
          <div className="tx"><Icon name="info" /><span>{t("rules")}</span></div>
        </form>
      </Modal>
    </>
  );
}
