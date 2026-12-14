"use client";
import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import type { ActionResult } from "@/i18n/msg";

/** New password + confirm. Used by /set-password and /reset-password. */
export function NewPasswordForm({ action, submitLabel }: { action: (s: ActionResult, fd: FormData) => Promise<ActionResult>; submitLabel: string }) {
  const t = useTranslations("password");
  const [state, run, pending] = useActionState(action, {});
  return (
    <form action={run} className="auth-f">
      <Field label={t("newPassword")} hint={t("rule", { min: 8 })} required>
        <Input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} />
      </Field>
      <Field label={t("confirmPassword")} required>
        <Input name="confirm" type="password" autoComplete="new-password" />
      </Field>
      {state.error && <p role="alert" className="auth-err">{state.error}</p>}
      <Button type="submit" variant="primary" block loading={pending}>{pending ? t("saving") : submitLabel}</Button>
    </form>
  );
}
