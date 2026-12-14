"use client";
import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { requestPasswordReset } from "@/actions/password";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import type { ActionResult } from "@/i18n/msg";

export function ForgotForm() {
  const t = useTranslations("forgot");
  const [state, run, pending] = useActionState<ActionResult, FormData>(requestPasswordReset, {});
  if (state.ok) return <p role="status" className="auth-ok">{state.ok}</p>;
  return (
    <form action={run} className="auth-f">
      <Field label={t("email")} required><Input name="email" type="email" autoComplete="email" /></Field>
      {state.error && <p role="alert" className="auth-err">{state.error}</p>}
      <Button type="submit" variant="primary" block loading={pending}>{pending ? t("sending") : t("send")}</Button>
    </form>
  );
}
