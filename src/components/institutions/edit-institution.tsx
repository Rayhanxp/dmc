"use client";
import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { updateInstitutionInfo, type InstitutionFormResult } from "@/actions/institutions";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import type { InstitutionProfile } from "@/lib/institution-data";

const FORM_ID = "edit-institution";

function Submit() {
  const { pending } = useFormStatus();
  const t = useTranslations("instEdit");
  return <Button type="submit" form={FORM_ID} variant="primary" loading={pending}>{t("save")}</Button>;
}

/**
 * "Edit info" on the Super Admin's institution page (033 update_institution_info): the Add form's fields without the
 * code (shown locked). Status and logo keep their own controls. Only changed fields are audited (in SQL).
 */
export function EditInstitution({ inst, name, previewOpen = false }: { inst: InstitutionProfile; name: string; /** Dev previews only. */ previewOpen?: boolean }) {
  const t = useTranslations("institutions.add");
  const te = useTranslations("instEdit");
  const tc = useTranslations("common");
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0);
  const [state, action] = useActionState<InstitutionFormResult, FormData>(updateInstitutionInfo, {});
  useEffect(() => { if (previewOpen) setOpen(true); }, [previewOpen]);
  useEffect(() => {
    if (state.ok) { toast.show({ tone: "ok", title: state.ok }); setOpen(false); router.refresh(); }
  }, [state, toast, router]);
  const f = state.ok ? {} : state.fields ?? {};
  // After an error the typed values come back (React resets a form after its action); otherwise the saved ones.
  const typed = !state.ok && state.values;
  const v = typed ? state.values! : {
    name: inst.name, nameBn: inst.name_bn ?? "", phone: inst.phone ?? "", address: inst.address ?? "", eiin: inst.eiin ?? "",
    boardCollegeCode: inst.board_college_code ?? "", establishedYear: inst.established_year ? String(inst.established_year) : "",
  };

  return (
    <>
      <Button icon="edit" onClick={() => { setKey((k) => k + 1); setOpen(true); }} aria-haspopup="dialog" aria-label={te("openAria", { name })}>{te("open")}</Button>
      <Modal open={open} onClose={() => setOpen(false)} form title={te("title")} description={te("sub")} initialFocus="#edit-inst-name"
        footer={<><Button onClick={() => setOpen(false)}>{tc("cancel")}</Button><Submit /></>}>
        <form key={key} id={FORM_ID} action={action} noValidate style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <input type="hidden" name="id" value={inst.id} />
          {!state.ok && state.error && <Notice tone="er">{state.error}</Notice>}
          <div className="fgrid">
          <div className="fcol">
          <Field label={t("name")} required error={f.name} hint={t("nameHint")} id="edit-inst-name">
            <Input name="name" defaultValue={v.name} autoComplete="off" maxLength={120} />
          </Field>
          <Field label={t("nameBn")} optional error={f.nameBn} hint={t("nameBnHint")}>
            <Input name="nameBn" defaultValue={v.nameBn} autoComplete="off" maxLength={120} lang="bn" />
          </Field>
          <div className="frow">
            <Field label={t("code")}>
              <Input value={inst.code} disabled readOnly className="num" />
            </Field>
            <Field label={t("phone")} optional error={f.phone}>
              <Input name="phone" defaultValue={v.phone} type="tel" autoComplete="off" inputMode="tel" maxLength={20} />
            </Field>
          </div>
          <div className="infob" role="note"><Icon name="lock" /><span>{te("codeNote")}</span></div>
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
          </div>
          </div>
        </form>
      </Modal>
    </>
  );
}
