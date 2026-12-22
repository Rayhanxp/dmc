"use client";
import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { login, type LoginState } from "@/actions/auth";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";

export function LoginForm({ notice }: { notice?: string }) {
  const t = useTranslations("auth");
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  const msg = state.error ?? notice;
  return (
    <form action={action} className="auth-f">
      <Field label={t("loginId")} hint={t("loginIdHint")} required>
        <Input name="login" type="text" autoComplete="username" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
          placeholder={t("loginIdPlaceholder")} className="mono" />
      </Field>
      <Field label={t("password")} required>
        <Input name="password" type="password" autoComplete="current-password" />
      </Field>
      {msg && <p role="alert" className="auth-err">{msg}</p>}
      <Button type="submit" variant="primary" block loading={pending}>{pending ? t("submitting") : t("submit")}</Button>
    </form>
  );
}
