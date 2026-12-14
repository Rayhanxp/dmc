"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { changeInstitutionStatus } from "@/actions/institutions";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { ConfirmDialog } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";

/** Activate / deactivate with confirmation. Deactivating asks for an optional reason (kept and audited). */
export function StatusControl({ id, name, status }: { id: string; name: string; status: "active" | "inactive" }) {
  const t = useTranslations("institution");
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const deactivating = status === "active";

  const run = async (): Promise<string | void> => {
    const r = await changeInstitutionStatus({ id, status: deactivating ? "inactive" : "active", reason: deactivating ? reason : undefined });
    if (r.error) return r.error;
    if (r.ok) toast.show({ tone: "ok", title: r.ok });
    setReason("");
    router.refresh();
  };

  return (
    <>
      <Button variant={deactivating ? "danger" : "secondary"} icon={deactivating ? "ban" : "check"} onClick={() => setOpen(true)}>
        {deactivating ? t("deactivate") : t("activate")}
      </Button>
      <ConfirmDialog open={open} onClose={() => setOpen(false)} onConfirm={run} tone={deactivating ? "er" : "ok"}
        title={deactivating ? t("deactivateTitle", { name }) : t("activateTitle", { name })}
        description={deactivating ? t("deactivateBody") : t("activateBody")}
        confirmLabel={deactivating ? t("deactivate") : t("activate")}>
        {deactivating && (
          <Field label={t("reason")} optional hint={t("reasonHint")} id="status-reason">
            <Textarea id="status-reason" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
      </ConfirmDialog>
    </>
  );
}
