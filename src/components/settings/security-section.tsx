"use client";
import { useActionState, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { changePassword, signOutOtherDevices } from "@/actions/password";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/feedback";
import { Chip } from "@/components/ui/chip";
import { Field, Input, Switch } from "@/components/ui/field";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import type { ActionResult } from "@/i18n/msg";

/**
 * Settings → Security (Super Admin and Institution Admin). `lastChanged` is pre-formatted on the server
 * (Latin digits, Asia/Dhaka). Two-step verification arrives in Phase 2b: until then its row is shown disabled ("Soon").
 */
export function SecuritySection({ lastChanged }: { lastChanged: string | null }) {
  const t = useTranslations("security");
  const tp = useTranslations("password");
  const tc = useTranslations("common");
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [state, run, pending] = useActionState<ActionResult, FormData>(changePassword, {});

  useEffect(() => {
    if (state.ok) { setOpen(false); toast.show({ tone: "ok", title: state.ok }); }
  }, [state, toast]);

  return (
    <section className="cd sec">
      <div className="sh1">{t("title")}</div>
      <div className="tr" aria-disabled="true">
        <div><b>{t("mfa")} <Chip tone="nt">{tc("soon")}</Chip></b><span className="hint">{t("mfaHint")}</span></div>
        <Switch checked={false} onChange={() => undefined} disabled label={t("mfaSoonAria")} />
      </div>
      <div className="tr">
        <div><b>{t("password")}</b><span className="hint">{lastChanged ? t("lastChanged", { when: lastChanged }) : t("neverChanged")}</span></div>
        <Button onClick={() => setOpen(true)}>{t("changePassword")}</Button>
      </div>
      <div className="tr">
        <div><b>{t("sessions")}</b><span className="hint">{t("sessionsHint")}</span></div>
        <Button onClick={() => setConfirmOut(true)}>{t("signOutOthers")}</Button>
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title={t("changePassword")} icon="key" tone="pr" busy={pending}
        footer={<><Button onClick={() => setOpen(false)} disabled={pending}>{t("cancel")}</Button>
          <Button type="submit" form="change-password" variant="primary" loading={pending}>{pending ? tp("saving") : t("changePassword")}</Button></>}>
        <form id="change-password" action={run} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Field label={tp("currentPassword")} required><Input name="current" type="password" autoComplete="current-password" /></Field>
          <Field label={tp("newPassword")} hint={tp("rule", { min: 8 })} required><Input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} /></Field>
          <Field label={tp("confirmPassword")} required><Input name="confirm" type="password" autoComplete="new-password" /></Field>
          <label className="chk"><input type="checkbox" name="signOutOthers" defaultChecked /> {t("alsoSignOut")}</label>
          {state.error && <Notice tone="er">{state.error}</Notice>}
        </form>
      </Modal>

      <ConfirmDialog open={confirmOut} onClose={() => setConfirmOut(false)} icon="logout" tone="wn"
        title={t("signOutOthersTitle")} description={t("signOutOthersBody")} confirmLabel={t("signOutOthers")}
        onConfirm={async () => {
          const r = await signOutOtherDevices();
          if (r.error) return r.error;
          if (r.ok) toast.show({ tone: "ok", title: r.ok });
        }} />
    </section>
  );
}
