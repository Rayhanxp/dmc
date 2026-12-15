"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { changeStudentClass, createStudent, setStudentFee, setStudentStatus, updateStudent, type StudentResult } from "@/actions/students";
import { Button } from "@/components/ui/button";
import { Field, Input, MoneyInput, Select, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { className, feeName } from "@/components/school/class-name";
import { formatMonth } from "@/i18n/format";
import type { Locale } from "@/i18n/config";
import { compareMoney, formatBDTFixed } from "@/lib/money";
import type { Assignment, ClassOption, FeeOption } from "@/lib/students-data";
import type { StudentStatus } from "@/lib/validators/students";

// Client side of Students. Each dialog calls one server action (one audited SQL function); SQL decides every month
// (when fees start or stop). The months shown here (`months`) are the same Dhaka months, read on the server.

export type Months = { this: string; next: string; today: string };
type Who = { id: string; name: string; code: string; status: StudentStatus; classId: string | null; className: string | null; /** Admitted in Kosh this month (021). */ admittedThisMonth?: boolean };

function useSave() {
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<StudentResult>({});
  const tc = useTranslations("common");
  const run = async (fn: () => Promise<StudentResult>): Promise<StudentResult | null> => {
    setBusy(true); setRes({});
    try {
      const r = await fn();
      if (r.error) { setRes(r); return null; }
      if (r.ok) toast.show({ tone: "ok", title: r.ok });
      if (r.warn) toast.show({ tone: "wn", title: r.warn });
      router.refresh();
      return r;
    } catch (e) {
      console.error(e);
      setRes({ error: tc("genericError") as StudentResult["error"] });
      return null;
    } finally { setBusy(false); }
  };
  return { busy, res, setRes, run };
}

const ym = (d: string) => d.slice(0, 7);

// ───────────────────────── add / edit ─────────────────────────

type ProfileValues = { code: string; name: string; section: string; roll: string; guardianName: string; guardianPhone: string; address: string; admittedOn: string };

function ProfileFields({ v, set, f, formId }: { v: ProfileValues; set: (p: Partial<ProfileValues>) => void; f: Record<string, string>; formId: string }) {
  const t = useTranslations("students.dialog");
  return (
    <>
      <div className="frow">
        <Field label={t("code")} required error={f.code} hint={t("codeHint")} id={`${formId}-code`}>
          <Input value={v.code} onChange={(e) => set({ code: e.target.value })} maxLength={30} autoComplete="off" />
        </Field>
        <Field label={t("admittedOn")} required error={f.admittedOn} hint={t("admittedOnHint")}>
          <Input type="date" value={v.admittedOn} onChange={(e) => set({ admittedOn: e.target.value })} />
        </Field>
      </div>
      <Field label={t("name")} required error={f.name}>
        <Input value={v.name} onChange={(e) => set({ name: e.target.value })} maxLength={100} autoComplete="off" />
      </Field>
      <div className="frow">
        <Field label={t("section")} optional error={f.section} hint={t("sectionHint")}>
          <Input value={v.section} onChange={(e) => set({ section: e.target.value })} maxLength={20} autoComplete="off" />
        </Field>
        <Field label={t("roll")} optional error={f.roll}>
          <Input value={v.roll} onChange={(e) => set({ roll: e.target.value.replace(/\D/g, "") })} inputMode="numeric" maxLength={5} />
        </Field>
      </div>
      <div className="frow">
        <Field label={t("guardianName")} optional error={f.guardianName}>
          <Input value={v.guardianName} onChange={(e) => set({ guardianName: e.target.value })} maxLength={100} autoComplete="off" />
        </Field>
        <Field label={t("guardianPhone")} optional error={f.guardianPhone} hint={t("phoneHint")}>
          <Input value={v.guardianPhone} onChange={(e) => set({ guardianPhone: e.target.value })} inputMode="tel" maxLength={16} autoComplete="off" />
        </Field>
      </div>
      <Field label={t("address")} optional error={f.address}>
        <Textarea value={v.address} onChange={(e) => set({ address: e.target.value })} maxLength={200} rows={2} />
      </Field>
    </>
  );
}

type FeeState = Record<string, { on: boolean; amount: string }>;
const feesFor = (cls: ClassOption | undefined, feeTypes: FeeOption[]): FeeState =>
  Object.fromEntries(feeTypes.map((f) => {
    const d = cls?.fees.find((x) => x.feeTypeId === f.id);
    return [f.id, { on: !!d, amount: d?.amount ?? f.amount }];
  }));

export function AddStudentButton({ classes, feeTypes, months, defaultClass }: { classes: ClassOption[]; feeTypes: FeeOption[]; months: Months; defaultClass?: string }) {
  const t = useTranslations("students.dialog");
  const tf = useTranslations("school.fees");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy, res, setRes, run } = useSave();
  const blank = (): ProfileValues => ({ code: "", name: "", section: "", roll: "", guardianName: "", guardianPhone: "", address: "", admittedOn: months.today });
  const [v, setV] = useState(blank);
  const [cls, setCls] = useState(defaultClass ?? "");
  const [from, setFrom] = useState<"this" | "next">("this");
  const [fees, setFees] = useState<FeeState>({});
  const f = (res.fields ?? {}) as Record<string, string>;
  const pickClass = (id: string) => { setCls(id); setFees(feesFor(classes.find((c) => c.id === id), feeTypes)); };
  const show = () => { setV(blank()); setFrom("this"); pickClass(defaultClass ?? ""); setRes({}); setOpen(true); };
  const submit = async () => {
    const r = await run(() => createStudent({ ...v, classId: cls || undefined, feesFrom: from,
      fees: feeTypes.filter((x) => fees[x.id]?.on).map((x) => ({ feeTypeId: x.id, amount: fees[x.id].amount })) }));
    if (r) { setOpen(false); if (r.id) router.push(`/students/${r.id}`); }
  };
  const formId = "student-new";
  const startMonth = formatMonth(ym(from === "this" ? months.this : months.next), locale);
  return (
    <>
      <Button variant="primary" icon="plus" onClick={show} aria-haspopup="dialog">{t("new")}</Button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} busy={busy} drawer title={t("newTitle")} description={t("newSub")} initialFocus={`#${formId}-code`}
        footer={<><Button onClick={() => setOpen(false)} disabled={busy}>{tc("cancel")}</Button>
          <Button variant="primary" type="submit" form={formId} loading={busy}>{t("create")}</Button></>}>
        <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} className="stack16">
          {res.error && <Notice tone="er">{res.error}</Notice>}
          <ProfileFields v={v} set={(p) => setV({ ...v, ...p })} f={f} formId={formId} />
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
              return (
                <div key={x.id} className="cf-row">
                  <label className="cf-check" htmlFor={id}>
                    <input id={id} type="checkbox" checked={s.on} onChange={(e) => setFees({ ...fees, [x.id]: { ...s, on: e.target.checked } })} />
                    <span><b>{feeName(x, locale)}</b><span className="hint">{x.frequency === "monthly" ? tf("monthly") : tf("oneTime")}{x.admissionOnly ? ` · ${tf("admissionOnly")}` : ""}</span></span>
                  </label>
                  <div className="cf-amt"><MoneyInput aria-label={t("feeAmountAria", { name: feeName(x, locale) })} value={s.amount} disabled={!s.on} maxLength={11}
                    onChange={(e) => setFees({ ...fees, [x.id]: { ...s, amount: e.target.value } })} /></div>
                </div>
              );
            })}
          </fieldset>
          <Field label={t("feesFrom")} required error={f.feesFrom}>
            <Select value={from} onChange={(e) => setFrom(e.target.value as "this" | "next")}>
              <option value="this">{t("fromThis", { month: formatMonth(ym(months.this), locale) })}</option>
              <option value="next">{t("fromNext", { month: formatMonth(ym(months.next), locale) })}</option>
            </Select>
          </Field>
          <div className="infob" role="note"><Icon name="info" /><span>{t("feesNote", { month: startMonth })}</span></div>
        </form>
      </Modal>
    </>
  );
}

export function EditStudentButton({ student }: { student: Who & ProfileValues }) {
  const t = useTranslations("students.dialog");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const { busy, res, setRes, run } = useSave();
  const init = (): ProfileValues => ({ code: student.code, name: student.name, section: student.section, roll: student.roll, guardianName: student.guardianName,
    guardianPhone: student.guardianPhone, address: student.address, admittedOn: student.admittedOn });
  const [v, setV] = useState(init);
  const f = (res.fields ?? {}) as Record<string, string>;
  const formId = `student-edit-${student.id}`;
  const submit = async () => { if (await run(() => updateStudent({ id: student.id, ...v }))) setOpen(false); };
  return (
    <>
      <Button icon="edit" onClick={() => { setV(init()); setRes({}); setOpen(true); }} aria-haspopup="dialog">{t("edit")}</Button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} busy={busy} drawer title={t("editTitle")} description={t("editSub")} initialFocus={`#${formId}-code`}
        footer={<><Button onClick={() => setOpen(false)} disabled={busy}>{tc("cancel")}</Button>
          <Button variant="primary" type="submit" form={formId} loading={busy}>{t("save")}</Button></>}>
        <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} className="stack16">
          {res.error && <Notice tone="er">{res.error}</Notice>}
          <ProfileFields v={v} set={(p) => setV({ ...v, ...p })} f={f} formId={formId} />
          <div className="infob" role="note"><Icon name="info" /><span>{t("editNote")}</span></div>
        </form>
      </Modal>
    </>
  );
}

// ───────────────────────── status ─────────────────────────

export function StatusButton({ student, to, outstanding, months }: { student: Who; to: StudentStatus; outstanding: string; months: Months }) {
  const t = useTranslations("students.status");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { busy, res, setRes, run } = useSave();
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
      <Button variant={to === "active" ? "primary" : "secondary"} icon={icon} onClick={() => { setReason(""); setRes({}); setOpen(true); }} aria-haspopup="dialog">{label}</Button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} busy={busy} icon={icon} tone={to === "active" ? "ok" : undefined}
        title={t(to === "active" ? "activeTitle" : to === "graduated" ? "graduateTitle" : "inactiveTitle", { name: student.name })}
        description={`${student.code}${student.className ? ` · ${student.className}` : ""}`}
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
export function StudentFeeButton({ student, feeTypes, months, row }: { student: Who; feeTypes: FeeOption[]; months: Months; row?: Assignment }) {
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
  // Admission & Registration (admission-only) can be added by hand only right after admission, in the same month (021).
  const choices = feeTypes.filter((x) => !x.admissionOnly || student.admittedThisMonth);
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
          <Button variant="primary" type="submit" form={formId} loading={busy} disabled={!feeId}>{t("save")}</Button>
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
        </form>
      </Modal>
    </>
  );
}
