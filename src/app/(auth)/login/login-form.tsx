"use client";
import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { login, type LoginState } from "@/actions/auth";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Icon } from "@/components/ui/icons";

/**
 * Sign-in form. Display only: the action, its throttle and its one generic "wrong ID or password" answer are unchanged.
 * A server that is not set up (missing env) gets its own, visibly different message (`setup`).
 */
export function LoginForm({ notice, noticeSetup = false }: { notice?: string; noticeSetup?: boolean }) {
  const t = useTranslations("auth");
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  const [show, setShow] = useState(false);
  const msg = state.error ?? notice;
  const setup = state.error ? !!state.setup : noticeSetup;
  return (
    <form action={action} className="auth-f">
      <Field label={t("loginId")} hint={t("loginIdHint")} required>
        <div className="auth-in">
          <Icon name="user" />
          <Input name="login" type="text" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            placeholder={t("loginIdPlaceholder")} className="mono" />
        </div>
      </Field>
      <Field label={t("password")} required>
        <div className="auth-in pw">
          <Icon name="lock" />
          <Input name="password" type={show ? "text" : "password"} autoComplete="current-password" />
          <button type="button" className="auth-eye" onClick={() => setShow((s) => !s)} aria-pressed={show}
            aria-label={show ? t("hidePassword") : t("showPassword")} title={show ? t("hidePassword") : t("showPassword")}>
            <Icon name={show ? "eyeoff" : "eye"} />
          </button>
        </div>
      </Field>
      {msg && (
        <div role="alert" className={`auth-msg ${setup ? "setup" : "bad"}`}>
          <Icon name={setup ? "settings" : "alert"} />
          <div>{setup && <b>{t("setupTitle")}</b>}<span>{msg}</span></div>
        </div>
      )}
      <Button type="submit" variant="primary" block loading={pending} className="auth-go">{pending ? t("submitting") : t("submit")}</Button>
    </form>
  );
}
