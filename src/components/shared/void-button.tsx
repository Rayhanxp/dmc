"use client";
import { useTranslations } from "next-intl";
import { ActionForm, Field } from "@/components/shared/action-form";
import { voidEntry } from "@/actions/finance";

export function VoidEntry({ kind, id }: { kind: "income" | "expense"; id: string }) {
  const t = useTranslations();
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-rose-700">{t("ui.void")}</summary>
      <div className="mt-2 w-64">
        <ActionForm action={voidEntry} submitLabel={t("common.confirm")}>
          <input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={id} />
          <Field label={t("ui.reason")} name="reason" />
        </ActionForm>
      </div>
    </details>
  );
}
