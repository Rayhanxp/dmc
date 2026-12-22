"use client";
import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { createInstitution, type InstitutionFormResult } from "@/actions/institutions";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";

const FORM_ID = "add-institution";

function Submit() {
  const { pending } = useFormStatus();
  const t = useTranslations("institutions.add");
  return <Button type="submit" form={FORM_ID} variant="primary" loading={pending}>{t("submit")}</Button>;
}

/**
 * "Add institution" button + wide centered form modal (6h; was a side drawer in design/SA-Institutions.dc.html), with every profile field of migration 011.
 * The code is set once: the database refuses any later change (receipt numbers carry it). `?add=1` opens it.
 */
export function AddInstitution({ initialOpen = false, previewState }: { initialOpen?: boolean; /** Dev previews only: show a result without submitting. */ previewState?: InstitutionFormResult }) {
  const t = useTranslations("institutions.add");
  const tc = useTranslations("common");
  const router = useRouter();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState<InstitutionFormResult, FormData>(createInstitution, previewState ?? {});
  const f = state.fields ?? {};
  const v = state.values ?? {};
  // Open after mount: the dialog portals into document.body, which the server render does not have.
  useEffect(() => { if (initialOpen) setOpen(true); }, [initialOpen]);
  const close = () => { setOpen(false); if (initialOpen) router.replace(path); };

  return (
    <>
      <Button variant="primary" icon="plus" onClick={() => setOpen(true)} aria-haspopup="dialog">{t("open")}</Button>
      <Modal open={open} onClose={close} form title={t("title")} description={t("sub")} initialFocus="#inst-name"
        footer={<><Button onClick={close}>{tc("cancel")}</Button><Submit /></>}>
        <form id={FORM_ID} action={action} noValidate style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          {state.error && <Notice tone="er">{state.error}</Notice>}
          <div className="fgrid">
          <div className="fcol">
          <div className="lb">{t("details")}</div>
          <Field label={t("name")} required error={f.name} hint={t("nameHint")} id="inst-name">
            <Input name="name" defaultValue={v.name} autoComplete="off" maxLength={120} />
          </Field>
          <Field label={t("nameBn")} optional error={f.nameBn} hint={t("nameBnHint")}>
            <Input name="nameBn" defaultValue={v.nameBn} autoComplete="off" maxLength={120} lang="bn" />
          </Field>
          <div className="frow">
            <Field label={t("code")} required error={f.code} hint={t("codeHint")}>
              <Input name="code" defaultValue={v.code} autoComplete="off" maxLength={9} placeholder={t("codePlaceholder")} style={{ textTransform: "uppercase" }} spellCheck={false} />
            </Field>
            <Field label={t("phone")} optional error={f.phone}>
              <Input name="phone" defaultValue={v.phone} type="tel" autoComplete="off" inputMode="tel" maxLength={20} />
            </Field>
          </div>
          <div className="infob" role="note"><Icon name="lock" /><span>{t("codeLocked")}</span></div>
          <Field label={t("address")} required error={f.address}>
            <Textarea name="address" defaultValue={v.address} rows={2} maxLength={200} />
          </Field>
          </div>
          <div className="fcol">
          <div className="lb">{t("official")}</div>
          <div className="frow">
            <Field label={t("eiin")} optional error={f.eiin} hint={t("eiinHint")}>
              <Input name="eiin" defaultValue={v.eiin} inputMode="numeric" autoComplete="off" maxLength={6} />
            </Field>
            <Field label={t("boardCode")} optional error={f.boardCollegeCode} hint={t("boardCodeHint")}>
              <Input name="boardCollegeCode" defaultValue={v.boardCollegeCode} inputMode="numeric" autoComplete="off" maxLength={8} />
            </Field>
          </div>
          <div className="frow">
            <Field label={t("year")} optional error={f.establishedYear}>
              <Input name="establishedYear" defaultValue={v.establishedYear} inputMode="numeric" autoComplete="off" maxLength={4} />
            </Field>
            <div className="fl" aria-hidden />
          </div>
          <div className="infob" role="note"><Icon name="adduser" /><span>{t("adminNext")}</span></div>
          </div>
          </div>
        </form>
      </Modal>
    </>
  );
}
