"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { addTemplateClasses, saveClass, saveClassFees, saveFeeType, setClassArchived, setFeeTypeActive, type FormResult } from "@/actions/classes";
import { Button } from "@/components/ui/button";
import { Field, Input, MoneyInput, Select } from "@/components/ui/field";
import { Notice } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import type { ClassRow, FeeTypeRow, TemplateRow } from "@/lib/school-data";
import { className, LEVELS } from "./class-name";

// Client side of Settings → Fee categories / Classes. Each dialog calls one server action (one audited SQL
// function), shows field errors next to the field, then refreshes the server-rendered page.

function useSave() {
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<FormResult>({});
  const tc = useTranslations("common");
  /** Runs the action; true when it succeeded (toast shown, page refreshed). */
  const run = async (fn: () => Promise<FormResult>): Promise<boolean> => {
    setBusy(true); setRes({});
    try {
      const r = await fn();
      if (r.error) { setRes(r); return false; }
      if (r.ok) toast.show({ tone: "ok", title: r.ok });
      router.refresh();
      return true;
    } catch (e) {
      console.error(e);
      setRes({ error: tc("genericError") as FormResult["error"] });
      return false;
    } finally { setBusy(false); }
  };
  return { busy, res, setRes, run };
}

// ───────────────────────── fee categories ─────────────────────────

export function FeeTypeButton({ row, assigned }: { row?: FeeTypeRow; /** Students have this category: billing is locked. */ assigned?: boolean }) {
  const t = useTranslations("school.fees");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const { busy, res, setRes, run } = useSave();
  const [v, setV] = useState({ name: row?.name ?? "", frequency: row?.frequency ?? "monthly", amount: row?.amount ?? "" });
  const f = res.fields ?? {};
  const show = () => { setV({ name: row?.name ?? "", frequency: row?.frequency ?? "monthly", amount: row?.amount ?? "" }); setRes({}); setOpen(true); };
  const submit = async () => { if (await run(() => saveFeeType({ id: row?.id, ...v }))) setOpen(false); };
  const formId = `fee-${row?.id ?? "new"}`;
  return (
    <>
      {row ? <Button size="sm" onClick={show} aria-label={t("editAria", { name: row.name })}>{t("edit")}</Button>
        : <Button variant="primary" icon="plus" onClick={show} aria-haspopup="dialog">{t("new")}</Button>}
      <Modal open={open} onClose={() => !busy && setOpen(false)} busy={busy} title={row ? t("dialogEdit") : t("dialogNew")} description={t("dialogSub")}
        initialFocus={`#${formId}-name`}
        footer={<>
          {row && <Button variant={row.active ? "danger" : "secondary"} icon={row.active ? "archive" : "restore"} onClick={() => setConfirm(true)} disabled={busy} className="mr-auto">
            {row.active ? t("archive") : t("restore")}</Button>}
          <Button onClick={() => setOpen(false)} disabled={busy}>{tc("cancel")}</Button>
          <Button variant="primary" type="submit" form={formId} loading={busy}>{row ? t("save") : t("create")}</Button>
        </>}>
        <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {res.error && <Notice tone="er">{res.error}</Notice>}
          <Field label={t("name")} required error={f.name} id={`${formId}-name`}>
            <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={60} autoComplete="off" />
          </Field>
          <Field label={t("billing")} required error={f.frequency} hint={assigned ? t("billingLocked") : undefined}>
            <Select value={v.frequency} disabled={assigned} onChange={(e) => setV({ ...v, frequency: e.target.value as FeeTypeRow["frequency"] })}>
              <option value="monthly">{t("monthly")}</option>
              <option value="one_time">{t("oneTime")}</option>
              {/* D2: shown, not selectable yet */}
              <option value="per_term" disabled>{t("soonOption", { label: t("perTerm") })}</option>
              <option value="yearly" disabled>{t("soonOption", { label: t("yearly") })}</option>
            </Select>
          </Field>
          <Field label={t("defaultAmount")} required error={f.amount} hint={t("defaultHint")}>
            <MoneyInput value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} maxLength={11} />
          </Field>
        </form>
      </Modal>
      {row && (
        <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} tone={row.active ? "er" : "ok"}
          title={row.active ? t("archiveTitle", { name: row.name }) : t("restoreTitle", { name: row.name })}
          description={row.active ? t("archiveBody") : t("restoreBody")}
          confirmLabel={row.active ? t("archive") : t("restore")}
          onConfirm={async () => {
            const r = await setFeeTypeActive({ id: row.id, on: !row.active });
            if (r.error) return r.error;
            await run(async () => r);
            setOpen(false);
          }} />
      )}
    </>
  );
}

// ───────────────────────── classes ─────────────────────────

export function ClassButton({ row }: { row?: ClassRow }) {
  const t = useTranslations("school.classes");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const { busy, res, setRes, run } = useSave();
  const init = () => ({ name: row?.name ?? "", nameBn: row?.name_bn ?? "", level: row?.level ?? "", sortOrder: row ? String(row.sortOrder) : "" });
  const [v, setV] = useState(init);
  const f = res.fields ?? {};
  const show = () => { setV(init()); setRes({}); setOpen(true); };
  const submit = async () => { if (await run(() => saveClass({ id: row?.id, ...v }))) setOpen(false); };
  const formId = `cls-${row?.id ?? "new"}`;
  const label = row ? className(row, locale) : "";
  return (
    <>
      {row ? <Button size="sm" onClick={show} aria-label={t("editAria", { name: label })}>{t("edit")}</Button>
        : <Button variant="primary" icon="plus" onClick={show} aria-haspopup="dialog">{t("new")}</Button>}
      <Modal open={open} onClose={() => !busy && setOpen(false)} busy={busy} title={row ? t("dialogEdit") : t("dialogNew")} description={t("dialogSub")}
        initialFocus={`#${formId}-name`}
        footer={<>
          {row && <Button variant={row.archived ? "secondary" : "danger"} icon={row.archived ? "restore" : "archive"} onClick={() => setConfirm(true)} disabled={busy} className="mr-auto">
            {row.archived ? t("restore") : t("archive")}</Button>}
          <Button onClick={() => setOpen(false)} disabled={busy}>{tc("cancel")}</Button>
          <Button variant="primary" type="submit" form={formId} loading={busy}>{row ? t("save") : t("create")}</Button>
        </>}>
        <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {res.error && <Notice tone="er">{res.error}</Notice>}
          <Field label={t("name")} required error={f.name} hint={t("nameHint")} id={`${formId}-name`}>
            <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={60} autoComplete="off" />
          </Field>
          <Field label={t("nameBn")} optional error={f.nameBn} hint={t("nameBnHint")}>
            <Input value={v.nameBn} onChange={(e) => setV({ ...v, nameBn: e.target.value })} maxLength={60} autoComplete="off" lang="bn" />
          </Field>
          <div className="frow">
            <Field label={t("level")} optional error={f.level} hint={t("levelHint")}>
              <Select value={v.level} onChange={(e) => setV({ ...v, level: e.target.value })}>
                <option value="">{t("levelNone")}</option>
                {LEVELS.map((l) => <option key={l} value={l}>{t(`levels.${l}`)}</option>)}
              </Select>
            </Field>
            <Field label={t("order")} optional={!row} required={!!row} error={f.sortOrder} hint={t("orderHint")}>
              <Input value={v.sortOrder} onChange={(e) => setV({ ...v, sortOrder: e.target.value })} inputMode="numeric" maxLength={3} />
            </Field>
          </div>
        </form>
      </Modal>
      {row && (
        <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} tone={row.archived ? "ok" : "er"}
          title={row.archived ? t("restoreTitle", { name: label }) : t("archiveTitle", { name: label })}
          description={row.archived ? t("restoreBody") : t("archiveBody", { n: row.activeStudents })}
          confirmLabel={row.archived ? t("restore") : t("archive")}
          onConfirm={async () => {
            const r = await setClassArchived({ id: row.id, on: !row.archived });
            if (r.error) return r.error;
            await run(async () => r);
            setOpen(false);
          }} />
      )}
    </>
  );
}

/** Default fees of one class: tick a category and type the amount (pre-filled with the category default). */
export function ClassFeesButton({ row, feeTypes }: { row: ClassRow; feeTypes: FeeTypeRow[] }) {
  const t = useTranslations("school.classes");
  const tf = useTranslations("school.fees");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const { busy, res, setRes, run } = useSave();
  const current = new Map(row.fees.map((f) => [f.feeTypeId, f.amount]));
  // Archived categories stay listed only while the class still uses them (so the admin can remove them).
  const options = feeTypes.filter((f) => f.active || current.has(f.id));
  const init = () => Object.fromEntries(options.map((f) => [f.id, { on: current.has(f.id), amount: current.get(f.id) ?? f.amount }]));
  const [v, setV] = useState(init);
  const show = () => { setV(init()); setRes({}); setOpen(true); };
  const submit = async () => {
    const fees = options.filter((f) => v[f.id]?.on).map((f) => ({ feeTypeId: f.id, amount: v[f.id].amount }));
    if (await run(() => saveClassFees({ classId: row.id, fees }))) setOpen(false);
  };
  const label = className(row, locale);
  const formId = `cf-${row.id}`;
  return (
    <>
      <Button size="sm" onClick={show} aria-label={t("feesAria", { name: label })}>{t("fees")}</Button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} busy={busy} title={t("feesTitle", { name: label })} description={t("feesSub")}
        footer={<><Button onClick={() => setOpen(false)} disabled={busy}>{tc("cancel")}</Button>
          <Button variant="primary" type="submit" form={formId} loading={busy} disabled={options.length === 0}>{t("feesSave")}</Button></>}>
        <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {res.error && <Notice tone="er">{res.error}</Notice>}
          {options.length === 0 && <Notice tone="wn">{t("feesNoCategories")}</Notice>}
          {options.map((f) => {
            const s = v[f.id];
            const id = `${formId}-${f.id}`;
            return (
              <div key={f.id} className="cf-row">
                <label className="cf-check" htmlFor={id}>
                  <input id={id} type="checkbox" checked={s.on} onChange={(e) => setV({ ...v, [f.id]: { ...s, on: e.target.checked } })} />
                  <span><b>{f.name}</b><span className="hint">{f.frequency === "monthly" ? tf("monthly") : tf("oneTime")}{!f.active ? ` · ${tf("archived")}` : ""}</span></span>
                </label>
                <div className="cf-amt">
                  <MoneyInput aria-label={t("feeAmountAria", { name: f.name })} value={s.amount} disabled={!s.on}
                    onChange={(e) => setV({ ...v, [f.id]: { ...s, amount: e.target.value } })} maxLength={11} />
                </div>
              </div>
            );
          })}
          <div className="infob" role="note"><Icon name="info" /><span>{t("feesNote")}</span></div>
        </form>
      </Modal>
    </>
  );
}

/** "Add from template": tick the standard classes the institution teaches; existing names are skipped. */
export function TemplateButton({ templates, existing }: { templates: TemplateRow[]; existing: string[] }) {
  const t = useTranslations("school.classes");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const { busy, res, setRes, run } = useSave();
  const have = new Set(existing.map((n) => n.toLowerCase()));
  const [picked, setPicked] = useState<string[]>([]);
  const show = () => { setPicked([]); setRes({}); setOpen(true); };
  const submit = async () => { if (await run(() => addTemplateClasses({ keys: picked }))) setOpen(false); };
  const groups = [...new Set(templates.map((x) => x.level))];
  return (
    <>
      <Button icon="layers" onClick={show} aria-haspopup="dialog">{t("template")}</Button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} busy={busy} title={t("templateTitle")} description={t("templateSub")}
        footer={<><Button onClick={() => setOpen(false)} disabled={busy}>{tc("cancel")}</Button>
          <Button variant="primary" loading={busy} disabled={picked.length === 0} onClick={() => void submit()}>{t("templateAdd", { n: picked.length })}</Button></>}>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {res.error && <Notice tone="er">{res.error}</Notice>}
          {groups.map((g) => (
            <fieldset key={g} className="tp-group">
              <legend className="lb">{t(`levels.${g}` as "levels.ssc_voc")} · <span className="hint">{templates.find((x) => x.level === g)?.board}</span></legend>
              {templates.filter((x) => x.level === g).map((x) => {
                const exists = have.has(x.name.toLowerCase());
                const id = `tp-${x.key}`;
                return (
                  <label key={x.key} htmlFor={id} className={`cf-check ${exists ? "dis" : ""}`}>
                    <input id={id} type="checkbox" disabled={exists} checked={exists || picked.includes(x.key)}
                      onChange={(e) => setPicked(e.target.checked ? [...picked, x.key] : picked.filter((k) => k !== x.key))} />
                    <span><b>{locale === "bn" ? x.name_bn : x.name}</b><span className="hint">{locale === "bn" ? x.name : x.name_bn}{exists ? ` · ${t("templateHave")}` : ""}</span></span>
                  </label>
                );
              })}
            </fieldset>
          ))}
          <div className="infob" role="note"><Icon name="info" /><span>{t("templateNote")}</span></div>
        </div>
      </Modal>
    </>
  );
}
