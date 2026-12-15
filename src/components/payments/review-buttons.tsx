"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { reviewSubmission } from "@/actions/remittance";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { ConfirmDialog } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";

const QUICK = ["slip", "reference", "amount"] as const; // design/Modals.dc.html · Reject
type Quick = (typeof QUICK)[number];

/** Reject (reason required, the institution sees it) and Approve (confirm) for one pending submission. Both are final.
 *  A quick reason only pre-fills the message; the written reason stays mandatory (3+ characters, checked by the action). */
export function ReviewButtons({ id, psNo, amountText, instName }: { id: string; psNo: string; amountText: string; instName: string }) {
  const t = useTranslations("payments.review");
  const toast = useToast();
  const router = useRouter();
  const [mode, setMode] = useState<"approve" | "reject" | null>(null);
  const [reason, setReason] = useState("");
  const [quick, setQuick] = useState<Quick | null>(null);

  const run = async (approve: boolean): Promise<string | void> => {
    const r = await reviewSubmission({ id, approve, note: approve ? undefined : reason });
    if (r.error) return r.error;
    if (r.ok) toast.show({ tone: approve ? "ok" : "wn", title: r.ok });
    setReason(""); setQuick(null);
    router.refresh();
  };

  return (
    <>
      <div className="rv-acts">
        <Button variant="danger" onClick={() => setMode("reject")}>{t("reject")}</Button>
        <Button variant="primary" icon="check" onClick={() => setMode("approve")}>{t("approve")}</Button>
      </div>
      <ConfirmDialog open={mode === "approve"} onClose={() => setMode(null)} onConfirm={() => run(true)} tone="ok"
        title={t("approveTitle", { ps: psNo })} description={t("approveBody", { amount: amountText, name: instName })}
        confirmLabel={t("approve")} />
      <ConfirmDialog open={mode === "reject"} onClose={() => setMode(null)} onConfirm={() => run(false)} tone="er"
        title={t("rejectTitle", { ps: psNo })} description={t("rejectBody", { amount: amountText, name: instName })}
        confirmLabel={t("rejectConfirm")}>
        <div className="fl">
          <span className="flb" id={`quick-${id}`}>{t("quick")}</span>
          <div className="seg full rv-quick" role="group" aria-labelledby={`quick-${id}`}>
            {QUICK.map((k) => (
              <button key={k} type="button" className={quick === k ? "on" : ""} aria-pressed={quick === k}
                onClick={() => { setQuick(k); setReason(t(`reasons.${k}`)); }}>{t(`quickLabels.${k}`)}</button>
            ))}
          </div>
          <span className="hint">{t("quickHint")}</span>
        </div>
        <Field label={t("reason")} hint={t("reasonHint")} required id="reject-reason">
          <Textarea rows={3} minLength={3} maxLength={300} value={reason} onChange={(e) => { setReason(e.target.value); setQuick(null); }} />
        </Field>
      </ConfirmDialog>
    </>
  );
}
