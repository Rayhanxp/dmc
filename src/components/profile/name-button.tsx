"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { setMyName } from "@/actions/profile";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { ConfirmDialog } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";

/** "Change name" (033 set_my_name): one's own name only, 2–100 characters, audited. Email and password are untouched. */
export function NameButton({ name }: { name: string }) {
  const t = useTranslations("profile");
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(name);
  const clean = value.trim().replace(/\s+/g, " ");

  const run = async (): Promise<string | void> => {
    const r = await setMyName({ fullName: value });
    if (r.error) return r.error;
    if (r.ok) toast.show({ tone: "ok", title: r.ok });
    router.refresh();
  };

  return (
    <>
      <Button size="sm" icon="edit" onClick={() => { setValue(name); setOpen(true); }} aria-haspopup="dialog" aria-label={t("changeAria")}>{t("change")}</Button>
      <ConfirmDialog open={open} onClose={() => setOpen(false)} onConfirm={run} icon="user"
        title={t("dialogTitle")} description={t("dialogSub")} confirmLabel={t("save")}
        confirmDisabled={clean.length < 2 || clean.length > 100 || clean === name}>
        <Field label={t("fullName")} hint={t("nameHint")} id="my-name">
          <Input id="my-name" value={value} onChange={(e) => setValue(e.target.value)} maxLength={100} autoComplete="name" />
        </Field>
      </ConfirmDialog>
    </>
  );
}
