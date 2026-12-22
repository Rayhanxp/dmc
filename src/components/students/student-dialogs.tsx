"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  changeStudentClass, createStudent, previewAdmission, setStudentFee, setStudentStatus, updateStudent, type AdmissionPreview, type NewStudentInput, type StudentResult,
} from "@/actions/students";
import { Button } from "@/components/ui/button";
import { Field, Input, MoneyInput, Select, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/feedback";
import { Icon, type IconName } from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import { className, feeName } from "@/components/school/class-name";
import { formatMonth } from "@/i18n/format";
import type { Locale } from "@/i18n/config";
import { compareMoney, formatBDTFixed } from "@/lib/money";
import { formatStudentNo } from "@/lib/student-no";
import type { Assignment, ClassOption, FeeOption } from "@/lib/students-data";
import type { StudentStatus } from "@/lib/validators/students";
import { BackfillDialog, OpeningBalanceDialog, type DueWho } from "./dues-dialogs";
import { useSave, type Months, type Who } from "./use-save";
import { Menu } from "@/components/ui/menu";
import { useToast } from "@/components/ui/toast";
import type { Picked } from "@/components/media/photo-editor";
import { PhotoEditor } from "@/components/media/lazy-editor";
import { mediaForm } from "@/components/media/photo-dialog";
import { uploadStudentPhoto } from "@/actions/media";

export type { Months, Who };

// Client side of Students. Each dialog calls one server action (one audited SQL function); SQL decides every month
// (when fees start or stop). The months shown here (`months`) are the same Dhaka months, read on the server.

const ym = (d: string) => d.slice(0, 7);

// ───────────────────────── add / edit ─────────────────────────

type ProfileValues = { code: string; name: string; fatherName: string; motherName: string; studentPhone: string; guardianPhone: string; address: string; admittedOn: string };

/** Student details. The student ID (035) is given by the database on save and never edited; `code` is only the optional old number. */
/** `part` splits the fields for a two-column form: "id" = number, names; "more" = phones, dates, address. */
function ProfileFields({ v, set, f, formId, studentNo, part }: { v: ProfileValues; set: (p: Partial<ProfileValues>) => void; f: Record<string, string>; formId: string; studentNo?: string; part?: "id" | "more" }) {
  const t = useTranslations("students.dialog");
  const id = part !== "more", more = part !== "id";
  return (
    <>
      {id && <>
      {studentNo
        ? <Field label={t("studentNo")} hint={t("studentNoFixed")}><Input value={formatStudentNo(studentNo)} readOnly className="num" /></Field>
        : <div className="infob" role="note"><Icon name="info" /><span>{t("studentNoAuto")}</span></div>}
      <Field label={t("name")} required error={f.name} id={`${formId}-name`}>
        <Input value={v.name} onChange={(e) => set({ name: e.target.value })} maxLength={100} autoComplete="off" />
      </Field>
      <div className="frow">
        <Field label={t("fatherName")} optional error={f.fatherName}>
          <Input value={v.fatherName} onChange={(e) => set({ fatherName: e.target.value })} maxLength={100} autoComplete="off" />
        </Field>
        <Field label={t("motherName")} optional error={f.motherName}>
          <Input value={v.motherName} onChange={(e) => set({ motherName: e.target.value })} maxLength={100} autoComplete="off" />
        </Field>
      </div>
      </>}
      {more && <>
      <div className="frow">
        <Field label={t("studentPhone")} optional error={f.studentPhone} hint={t("phoneHint")}>
          <Input value={v.studentPhone} onChange={(e) => set({ studentPhone: e.target.value })} inputMode="tel" maxLength={16} autoComplete="off" />
        </Field>
        <Field label={t("guardianPhone")} optional error={f.guardianPhone} hint={t("phoneHint")}>
          <Input value={v.guardianPhone} onChange={(e) => set({ guardianPhone: e.target.value })} inputMode="tel" maxLength={16} autoComplete="off" />
        </Field>
      </div>
      <div className="frow">
        <Field label={t("admittedOn")} required error={f.admittedOn} hint={t("admittedOnHint")}>
          <Input type="date" value={v.admittedOn} onChange={(e) => set({ admittedOn: e.target.value })} />
        </Field>
        <Field label={t("oldNo")} optional error={f.code} hint={t("oldNoHint")}>
          <Input value={v.code} onChange={(e) => set({ code: e.target.value })} maxLength={30} autoComplete="off" />
        </Field>
      </div>
      <Field label={t("address")} optional error={f.address}>
        <Textarea value={v.address} onChange={(e) => set({ address: e.target.value })} maxLength={200} rows={2} />
      </Field>
      </>}
    </>
  );
}

type FeeState = Record<string, { on: boolean; amount: string }>;
const feesFor = (cls: ClassOption | undefined, feeTypes: FeeOption[], existing = false): FeeState =>
  Object.fromEntries(feeTypes.map((f) => {
    const d = cls?.fees.find((x) => x.feeTypeId === f.id);
    return [f.id, { on: !!d && !(existing && f.admissionOnly), amount: d?.amount ?? f.amount }];
  }));
const KINDS = [false, true] as const;

export function AddStudentButton({ classes, feeTypes, months, defaultClass }: { classes: ClassOption[]; feeTypes: FeeOption[]; months: Months; defaultClass?: string }) {
  const t = useTranslations("students.dialog");
  const tf = useTranslations("school.fees");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy, res, setRes, run } = useSave();
  const blank = (): ProfileValues => ({ code: "", name: "", fatherName: "", motherName: "", studentPhone: "", guardianPhone: "", address: "", admittedOn: months.today });
  const [v, setV] = useState(blank);
  const [cls, setCls] = useState(defaultClass ?? "");
  // "" = the admission month (SQL default). Otherwise YYYY-MM between the admission month and next month.
  const [from, setFrom] = useState("");
  const [fees, setFees] = useState<FeeState>({});
  // Existing student (already paid admission/registration): admission-only fees off and locked, fees from this month.
  const [existing, setExisting] = useState(false);
  const [preview, setPreview] = useState<AdmissionPreview | null>(null);
  const [checking, setChecking] = useState(false);
  // Optional photo (media PR): cropped and compressed in the browser now, uploaded only once the student exists.
  const [photo, setPhoto] = useState<Picked | null>(null);
  const [photoKey, setPhotoKey] = useState(0);
  const [uploading, setUploading] = useState(false);
  const toast = useToast();
  const tm = useTranslations("media");
  const f = (res.fields ?? {}) as Record<string, string>;
  const pickClass = (id: string, ex = existing) => { setCls(id); setFees(feesFor(classes.find((c) => c.id === id), feeTypes, ex)); setPreview(null); };
  const pickKind = (ex: boolean) => { setExisting(ex); setFrom(ex ? ym(months.this) : ""); pickClass(cls, ex); };
  const show = () => { setV(blank()); setFrom(""); setExisting(false); pickClass(defaultClass ?? "", false); setRes({}); setPreview(null); setPhoto(null); setPhotoKey((k) => k + 1); setOpen(true); };
  const admMonth = /^\d{4}-\d{2}/.test(v.admittedOn) ? ym(v.admittedOn) : ym(months.today);
  const fromMonth = from && from >= admMonth ? from : admMonth;
  const fromOptions = admMonth <= ym(months.next) ? monthRange(admMonth, ym(months.next)) : [ym(months.this)];
  const input = (total?: string): NewStudentInput => ({ ...v, classId: cls || undefined, feesFrom: fromMonth, backfillTotal: total, existing,
    fees: feeTypes.filter((x) => fees[x.id]?.on && !(existing && x.admissionOnly)).map((x) => ({ feeTypeId: x.id, amount: fees[x.id].amount })) });
  const past = fromMonth < ym(months.this);
  const submit = async () => {
    // Fees from a past month: show SQL's preview first; create only after an explicit confirm with that total.
    if (past && !preview) {
      setChecking(true); setRes({});
      let r: Awaited<ReturnType<typeof previewAdmission>>;
      try { r = await previewAdmission(input()); }
      catch (e) { console.error(e); setRes({ error: tc("genericError") as StudentResult["error"] }); return; }
      finally { setChecking(false); }
      if (r.error) { setRes(r); return; }
      if (r.preview && r.preview.past > 0 && compareMoney(r.preview.total, 0) > 0) { setPreview(r.preview); return; }
      // Nothing to charge in past months (no fees picked): create straight away.
    }
    const r = await run(() => createStudent(input(preview?.total)));
    if (!r) { setPreview(null); return; }
    if (r.id && photo) await savePhoto(r.id, photo);
    setOpen(false); if (r.id) router.push(`/students/${r.id}`);
  };
  // The student is already saved: a failed photo never undoes that; the toast says so and the profile offers "Add photo".
  const savePhoto = async (id: string, p: Picked) => {
    setUploading(true);
    try {
      const fd = await mediaForm("student", p, id);
      const u = fd ? await uploadStudentPhoto(fd) : { error: tm("errors.encode") };
      if (u.error) toast.show({ tone: "wn", title: tm("afterCreateFailed", { reason: u.error }) });
    } catch (e) {
      console.error(e);
      toast.show({ tone: "wn", title: tm("afterCreateFailed", { reason: tm("errors.failed") }) });
    } finally { setUploading(false); }
  };
  const formId = "student-new";
  const startMonth = formatMonth(fromMonth, locale);
  return (
    <>
      <Button variant="primary" icon="plus" onClick={show} aria-haspopup="dialog">{t("new")}</Button>
      <Modal open={open} onClose={() => !busy && !uploading && setOpen(false)} busy={busy || uploading} form title={t("newTitle")} description={t("newSub")} initialFocus={`#${formId}-name`}
        footer={preview ? <><Button onClick={() => setPreview(null)} disabled={busy}>{t("back")}</Button>
          <Button variant="primary" type="submit" form={formId} loading={busy || uploading}>{t("confirmCreate", { count: preview.count })}</Button></>
          : <><Button onClick={() => setOpen(false)} disabled={busy || checking || uploading}>{tc("cancel")}</Button>
          <Button variant="primary" type="submit" form={formId} loading={busy || checking || uploading}>{past ? t("checkMonths") : t("create")}</Button></>}>
        <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} className="stack16">
          {res.error && <Notice tone="er">{res.error}</Notice>}
          {preview ? <AdmissionPreviewView p={preview} name={v.name} locale={locale} thisMonth={ym(months.this)} /> : <div className="fgrid">
          <div className="fcol">
          <fieldset className="fl">
            <legend className="flb">{t("kind")}</legend>
            <div className="seg full" role="radiogroup" aria-label={t("kind")}>
              {KINDS.map((ex) => (
                <label key={String(ex)} className={`seg-o ${existing === ex ? "on" : ""}`}>
                  <input type="radio" name={`${formId}-kind`} checked={existing === ex} onChange={() => pickKind(ex)} />{ex ? t("kindExisting") : t("kindNew")}
                </label>
              ))}
            </div>
            {existing && <p className="hint">{t("kindExistingHint")}</p>}
          </fieldset>
          <ProfileFields v={v} set={(p) => { setV({ ...v, ...p }); setPreview(null); }} f={f} formId={formId} />
          </div>
          <div className="fcol">
          <fieldset className="fl">
            <legend className="flb">{tm("optional")}</legend>
            <PhotoEditor key={photoKey} kind="student" onChange={setPhoto} disabled={busy || uploading} />
            {photo && <p className="hint">{tm("pickedNote")}</p>}
          </fieldset>
          <Field label={t("class")} optional error={f.classId} hint={classes.length ? t("classHint") : t("noClasses")}>
            <Select value={cls} onChange={(e) => pickClass(e.target.value)}>
              <option value="">{t("noClass")}</option>
              {classes.map((c) => <option key={c.id} value={c.id}>{className(c, locale)}</option>)}
            </Select>
          </Field>
          <fieldset className="tp-group">
            <legend className="lb">{t("fees")}</legend>
            {feeTypes.length === 0 && <p className="hint">{t("noFeeTypes")}</p>}
            {feeTypes.map((x) => {
              const s = fees[x.id] ?? { on: false, amount: x.amount };
              const id = `${formId}-fee-${x.id}`;
              const locked = existing && x.admissionOnly;
              return (
                <div key={x.id} className="cf-row">
                  <label className="cf-check" htmlFor={id}>
                    <input id={id} type="checkbox" checked={s.on && !locked} disabled={locked} onChange={(e) => setFees({ ...fees, [x.id]: { ...s, on: e.target.checked } })} />
                    <span><b>{feeName(x, locale)}</b><span className="hint">{x.frequency === "monthly" ? tf("monthly") : tf("oneTime")}{x.admissionOnly ? ` · ${tf("admissionOnly")}` : ""}{locked ? ` · ${t("admissionPaid")}` : ""}</span></span>
                  </label>
                  <div className="cf-amt"><MoneyInput aria-label={t("feeAmountAria", { name: feeName(x, locale) })} value={s.amount} disabled={!s.on || locked} maxLength={11}
                    onChange={(e) => setFees({ ...fees, [x.id]: { ...s, amount: e.target.value } })} /></div>
                </div>
              );
            })}
          </fieldset>
          <Field label={t("feesFrom")} required error={f.feesFrom ?? f.month} hint={t("feesFromHint")}>
            <Select value={fromMonth} onChange={(e) => setFrom(e.target.value)}>
              {fromOptions.map((m) => <option key={m} value={m}>{formatMonth(m, locale)}{m === admMonth ? ` · ${t("admissionMonth")}` : m === ym(months.this) ? ` · ${t("thisMonth")}` : ""}</option>)}
            </Select>
          </Field>
          <div className="infob" role="note"><Icon name="info" /><span>{past ? t("feesNotePast", { month: startMonth }) : existing ? t("existingNote", { month: startMonth }) : t("feesNote", { month: startMonth })}</span></div>
          </div>
          </div>}
        </form>
      </Modal>
    </>
  );
}

function monthRange(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  while ((y < ty || (y === ty && m <= tm)) && out.length < 72) { out.push(`${y}-${String(m).padStart(2, "0")}`); m++; if (m > 12) { m = 1; y++; } }
  return out;
}

/** SQL's admission preview: every month that will be created now, one row each, and the total. */
function AdmissionPreviewView({ p, name, locale, thisMonth }: { p: AdmissionPreview; name: string; locale: Locale; thisMonth: string }) {
  const t = useTranslations("students.backfill");
  return (
    <div className="stack16" aria-live="polite">
      <div className="ch1">{t("admTitle", { name })}</div>
      <div className="cd bf-prev">
        <ul className="plain bf-list">
          {p.months.map((m) => (
            <li key={m.period} className="kv2">
              <span>{formatMonth(ym(m.period), locale)}{ym(m.period) === thisMonth ? ` · ${t("thisMonth")}` : ""}
                <small className="hint">{m.items.map((i) => feeName(i, locale)).join(" + ")}</small></span>
              <b className="num">{formatBDTFixed(m.amount)}</b>
            </li>
          ))}
        </ul>
        <div className="kv2 bf-total">
          <span className="num">{p.perMonth ? t("formula", { count: p.count, amount: formatBDTFixed(p.perMonth) }) : t("formulaMixed", { count: p.count })}</span>
          <b className="num">{formatBDTFixed(p.total)}</b>
        </div>
      </div>
      <div className="tx"><Icon name="warn" /><span>{t("warn")}</span></div>
    </div>
  );
}

export function EditStudentButton({ student }: { student: Who & ProfileValues }) {
  const t = useTranslations("students.dialog");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const { busy, res, setRes, run } = useSave();
  const init = (): ProfileValues => ({ code: student.code, name: student.name, fatherName: student.fatherName, motherName: student.motherName, studentPhone: student.studentPhone,
    guardianPhone: student.guardianPhone, address: student.address, admittedOn: student.admittedOn });
  const [v, setV] = useState(init);
  const f = (res.fields ?? {}) as Record<string, string>;
  const formId = `student-edit-${student.id}`;
  const submit = async () => { if (await run(() => updateStudent({ id: student.id, ...v }))) setOpen(false); };
  return (
    <>
      <Button icon="edit" onClick={() => { setV(init()); setRes({}); setOpen(true); }} aria-haspopup="dialog">{t("edit")}</Button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} busy={busy} form title={t("editTitle")} description={t("editSub")} initialFocus={`#${formId}-name`}
        footer={<><Button onClick={() => setOpen(false)} disabled={busy}>{tc("cancel")}</Button>
          <Button variant="primary" type="submit" form={formId} loading={busy}>{t("save")}</Button></>}>
        <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} className="stack16">
          {res.error && <Notice tone="er">{res.error}</Notice>}
          <div className="fgrid">
            <div className="fcol"><ProfileFields v={v} set={(p) => setV({ ...v, ...p })} f={f} formId={formId} studentNo={student.studentNo} part="id" /></div>
            <div className="fcol"><ProfileFields v={v} set={(p) => setV({ ...v, ...p })} f={f} formId={formId} part="more" /></div>
            <div className="infob full" role="note"><Icon name="info" /><span>{t("editNote")}</span></div>
          </div>
        </form>
      </Modal>
    </>
  );
}

// ───────────────────────── status ─────────────────────────

export function StatusButton({ student, to, outstanding, months }: { student: Who; to: StudentStatus; outstanding: string; months: Months }) {
  const t = useTranslations("students.status");
  const [open, setOpen] = useState(false);
  const label = to === "active" ? t("toActive") : to === "graduated" ? t("toGraduated") : t("toInactive");
  const icon = to === "active" ? "restore" : to === "graduated" ? "student" : "archive";
  return (
    <>
      <Button variant={to === "active" ? "primary" : "secondary"} icon={icon} onClick={() => setOpen(true)} aria-haspopup="dialog">{label}</Button>
      {open && <StatusDialog student={student} to={to} outstanding={outstanding} months={months} open onClose={() => setOpen(false)} />}
    </>
  );
}

/** Status change dialog (mounted while open; also opened from the profile's More menu). */
export function StatusDialog({ student, to, outstanding, months, open, onClose }: {
  student: Who; to: StudentStatus; outstanding: string; months: Months; open: boolean; onClose: () => void;
}) {
  const t = useTranslations("students.status");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const setOpen = (o: boolean) => { if (!o) onClose(); };
  const [reason, setReason] = useState("");
  const { busy, res, run } = useSave();
  const needReason = to !== "active";
  const month = formatMonth(ym(months.this), locale);
  const owes = compareMoney(outstanding, 0) > 0;
  const body = to === "active" ? t("activeBody", { month })
    : student.status === "active" ? t(to === "graduated" ? "graduateBody" : "inactiveBody", { month })
    : t("labelBody");
  const submit = async () => { if (await run(() => setStudentStatus({ id: student.id, status: to, reason }))) setOpen(false); };
  const label = to === "active" ? t("toActive") : to === "graduated" ? t("toGraduated") : t("toInactive");
  const icon = to === "active" ? "restore" : to === "graduated" ? "student" : "archive";
  return (
    <>
      <Modal open={open} onClose={() => !busy && setOpen(false)} busy={busy} icon={icon} tone={to === "active" ? "ok" : undefined}
        title={t(to === "active" ? "activeTitle" : to === "graduated" ? "graduateTitle" : "inactiveTitle", { name: student.name })}
        description={`${formatStudentNo(student.studentNo)}${student.className ? ` · ${student.className}` : ""}`}
        footer={<><Button onClick={() => setOpen(false)} disabled={busy}>{tc("cancel")}</Button>
          <Button variant="primary" onClick={() => void submit()} loading={busy}>{label}</Button></>}>
        <div className="stack16">
          {res.error && <Notice tone="er">{res.error}</Notice>}
          <div className="tx"><Icon name={to === "active" ? "info" : "warn"} /><span>{body}{owes && <> {t("owes", { amount: formatBDTFixed(outstanding) })}</>}</span></div>
          <Field label={t("reason")} required={needReason} optional={!needReason} error={res.fields?.reason} hint={t("reasonHint")}>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoComplete="off" />
          </Field>
        </div>
      </Modal>
    </>
  );
}

// ───────────────────────── class change ─────────────────────────

export function ClassChangeButton({ student, classes, feeTypes, months }: { student: Who; classes: ClassOption[]; feeTypes: FeeOption[]; months: Months }) {
  const t = useTranslations("students.classChange");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const [open, setOpen] = useState(false);
  const [cls, setCls] = useState("");
  const [reason, setReason] = useState("");
  const { busy, res, setRes, run } = useSave();
  const choice = classes.find((c) => c.id === cls);
  const monthly = (choice?.fees ?? []).map((f) => ({ ...f, type: feeTypes.find((x) => x.id === f.feeTypeId) })).filter((f) => f.type?.frequency === "monthly");
  const oneTime = (choice?.fees ?? []).filter((f) => feeTypes.find((x) => x.id === f.feeTypeId)?.frequency === "one_time").length;
  const next = formatMonth(ym(months.next), locale);
  const options = classes.filter((c) => c.id !== student.classId);
  const submit = async () => { if (await run(() => changeStudentClass({ id: student.id, classId: cls, reason }))) setOpen(false); };
  return (
    <>
      <Button icon="layers" onClick={() => { setCls(""); setReason(""); setRes({}); setOpen(true); }} disabled={student.status !== "active"}
        aria-haspopup="dialog" title={student.status !== "active" ? t("onlyActive") : undefined}>{t("button")}</Button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} busy={busy} title={t("title", { name: student.name })}
        description={t("sub", { from: student.className ?? t("none"), month: next })}
        footer={<><Button onClick={() => setOpen(false)} disabled={busy}>{tc("cancel")}</Button>
          <Button variant="primary" onClick={() => void submit()} loading={busy} disabled={!cls}>{t("confirm", { month: next })}</Button></>}>
        <div className="stack16">
          {res.error && <Notice tone="er">{res.error}</Notice>}
          <Field label={t("to")} required error={res.fields?.classId}>
            <Select value={cls} onChange={(e) => setCls(e.target.value)}>
              <option value="">{t("pick")}</option>
              {options.map((c) => <option key={c.id} value={c.id}>{className(c, locale)}</option>)}
            </Select>
          </Field>
          {choice && (
            <div className="cd pad" aria-live="polite">
              <div className="lb">{t("newFees", { month: next })}</div>
              {monthly.length === 0 ? <p className="hint">{t("noFees")}</p> : (
                <ul className="plain">{monthly.map((f) => <li key={f.feeTypeId} className="row-between"><span>{f.type ? feeName(f.type, locale) : ""}</span><span className="num">{formatBDTFixed(f.amount)}</span></li>)}</ul>
              )}
              {oneTime > 0 && <p className="hint">{t("oneTimeSkipped", { n: oneTime })}</p>}
            </div>
          )}
          <div className="infob" role="note"><Icon name="info" /><span>{t("note", { month: formatMonth(ym(months.this), locale) })}</span></div>
          <Field label={t("reason")} optional error={res.fields?.reason}>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoComplete="off" />
          </Field>
        </div>
      </Modal>
    </>
  );
}

// ───────────────────────── a student's own fee ─────────────────────────

/** Change / stop one current fee (row given), or add a fee (no row). */
export function StudentFeeButton({ student, feeTypes, months, row }: { student: DueWho; feeTypes: FeeOption[]; months: Months; row?: Assignment }) {
  const t = useTranslations("students.fee");
  const tf = useTranslations("school.fees");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const [open, setOpen] = useState(false);
  const [feeId, setFeeId] = useState(row?.feeTypeId ?? "");
  const [amount, setAmount] = useState(row?.amount ?? "");
  const [month, setMonth] = useState(ym(row?.start ?? months.this));
  const { busy, res, setRes, run } = useSave();
  const type = feeTypes.find((x) => x.id === feeId) ?? (row ? { id: row.feeTypeId, name: row.name, nameBn: row.nameBn, frequency: row.frequency, amount: row.amount, admissionOnly: row.admissionOnly } : undefined);
  // An admission-only fee is added by hand only when the admission date is in this month; for an earlier admission the
  // admin creates it in the admission month through the preview/confirm dialog (022b backfill_fee; decision A.2).
  const choices = feeTypes;
  const viaBackfill = !row && !!type?.admissionOnly && !student.admittedThisMonth;
  const [backfill, setBackfill] = useState<string | null>(null);
  const rowName = row ? feeName(row, locale) : "";
  const oneTime = type?.frequency === "one_time";
  const next = formatMonth(ym(months.next), locale);
  const monthOptions = Array.from({ length: 12 }, (_, i) => {
    const [y, m] = months.this.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + i, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  });
  const show = () => { setFeeId(row?.feeTypeId ?? ""); setAmount(row?.amount ?? ""); setMonth(ym(row?.start && row.start > months.this ? row.start : months.this)); setRes({}); setOpen(true); };
  const save = async (stop: boolean) => {
    if (await run(() => setStudentFee({ id: student.id, feeTypeId: feeId, amount: stop ? "" : amount, month: oneTime ? month : undefined }))) setOpen(false);
  };
  const disabled = student.status !== "active";
  const formId = `sfee-${student.id}-${row?.id ?? "new"}`;
  return (
    <>
      {row ? <Button size="sm" onClick={show} disabled={disabled} aria-label={t("changeAria", { name: rowName })}>{t("change")}</Button>
        : <Button size="sm" icon="plus" onClick={show} disabled={disabled} title={disabled ? t("onlyActive") : undefined}>{t("add")}</Button>}
      <Modal open={open} onClose={() => !busy && setOpen(false)} busy={busy} title={row ? t("changeTitle", { name: rowName }) : t("addTitle")}
        description={oneTime ? t("oneTimeSub") : t("monthlySub", { month: next })}
        footer={<>
          {row && <Button variant="danger" icon="archive" onClick={() => void save(true)} disabled={busy} className="mr-auto">{oneTime ? t("cancelFee") : t("stop", { month: next })}</Button>}
          <Button onClick={() => setOpen(false)} disabled={busy}>{tc("cancel")}</Button>
          {viaBackfill ? <Button variant="primary" onClick={() => { setOpen(false); setBackfill(feeId); }}>{t("checkAdmission")}</Button>
            : <Button variant="primary" type="submit" form={formId} loading={busy} disabled={!feeId}>{t("save")}</Button>}
        </>}>
        <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); void save(false); }} className="stack16">
          {res.error && <Notice tone="er">{res.error}</Notice>}
          {!row && (
            <Field label={t("category")} required error={res.fields?.feeTypeId}>
              <Select value={feeId} onChange={(e) => { setFeeId(e.target.value); setAmount(feeTypes.find((x) => x.id === e.target.value)?.amount ?? ""); }}>
                <option value="">{t("pick")}</option>
                {choices.map((x) => <option key={x.id} value={x.id}>{feeName(x, locale)} · {x.frequency === "monthly" ? tf("monthly") : tf("oneTime")}</option>)}
              </Select>
            </Field>
          )}
          {viaBackfill ? <div className="infob" role="note"><Icon name="info" /><span>{t("admissionEarlier", { month: formatMonth(ym(student.admissionMonth), locale) })}</span></div> : <>
          {oneTime && (
            <Field label={t("month")} required error={res.fields?.month}>
              <Select value={month} onChange={(e) => setMonth(e.target.value)} disabled={!!row}>
                {monthOptions.map((m) => <option key={m} value={m}>{formatMonth(m, locale)}</option>)}
              </Select>
            </Field>
          )}
          <Field label={t("amount")} required error={res.fields?.amount}>
            <MoneyInput value={amount} onChange={(e) => setAmount(e.target.value)} maxLength={11} />
          </Field>
          <div className="infob" role="note"><Icon name="info" /><span>{oneTime ? t("oneTimeNote") : t("monthlyNote", { month: next, now: formatMonth(ym(months.this), locale) })}</span></div>
          </>}
        </form>
      </Modal>
      {backfill && <BackfillDialog student={student} feeTypes={feeTypes} months={months} fee={backfill} onClose={() => setBackfill(null)} />}
    </>
  );
}

// ───────────────────────── "More" menu on the profile ─────────────────────────

type Which = null | "inactive" | "graduated" | "active" | "backfill" | "opening";

export function ProfileMoreMenu({ student, feeTypes, months, outstanding }: {
  student: DueWho; feeTypes: FeeOption[]; months: Months; outstanding: string;
}) {
  const t = useTranslations("students.more");
  const ts = useTranslations("students.status");
  const [which, setWhich] = useState<Which>(null);
  const active = student.status === "active";
  const close = () => setWhich(null);
  type Item = { w: Exclude<Which, null>; icon: IconName; label: string };
  const items: Item[] = [
    ...(active ? [{ w: "backfill" as const, icon: "calendar" as const, label: t("backfill") }] : []),
    { w: "opening", icon: "plus", label: t("opening") },
    ...(active ? [{ w: "inactive" as const, icon: "archive" as const, label: ts("toInactive") }, { w: "graduated" as const, icon: "student" as const, label: ts("toGraduated") }]
      : [{ w: "active" as const, icon: "restore" as const, label: ts("toActive") }]),
  ];
  return (
    <>
      <Menu triggerClass="bt" triggerLabel={t("label")} trigger={<>{t("label")}<Icon name="chevdown" /></>}>
        {items.map((i) => <button key={i.w} type="button" role="menuitem" onClick={() => setWhich(i.w)}><Icon name={i.icon} />{i.label}</button>)}
      </Menu>
      {which === "backfill" && <BackfillDialog student={student} feeTypes={feeTypes} months={months} onClose={close} />}
      {which === "opening" && <OpeningBalanceDialog student={student} onClose={close} />}
      {(which === "inactive" || which === "graduated" || which === "active") &&
        <StatusDialog student={student} to={which} outstanding={outstanding} months={months} open onClose={close} />}
    </>
  );
}
