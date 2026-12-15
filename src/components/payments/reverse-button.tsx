"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { reverseSubmission } from "@/actions/remittance";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Icon } from "@/components/ui/icons";
import { ConfirmDialog } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";

const QUICK = ["notReceived", "wrongAmount", "wrongInstitution"] as const;
type Quick = (typeof QUICK)[number];
const norm = (v: string) => v.trim().toUpperCase();

/**
 * Reverse a mistaken approval (docs/plans/remittance-reversal.md, option A). The Super Admin types the PS number to
 * confirm (the button stays disabled until it matches; the database compares it again) and writes a reason of 10+
 * characters that the institution will see. `oldDays` (> 30) shows a warning: the money may already be reported.
 * `requestId` comes from the server, one per page render, so a double click or a retry cannot reverse twice.
 */
export function ReverseButton({ id, psNo, amountText, instName, availableNow, availableAfter, oldDays, requestId }: {
  id: string; psNo: string; amountText: string; instName: string; availableNow: string; availableAfter: string;
  oldDays: number | null; requestId: string;
}) {
  const t = useTranslations("payments.reverse");
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const [quick, setQuick] = useState<Quick | null>(null);
  const matches = norm(typed) === norm(psNo);
  const reasonOk = reason.trim().length >= 10;

  const run = async (): Promise<string | void> => {
    const r = await reverseSubmission({ id, reason, psNo: typed, requestId });
    if (r.error) return r.error;
    if (r.ok) toast.show({ tone: "wn", title: r.ok });
    setReason(""); setTyped(""); setQuick(null);
    router.refresh();
  };
  const close = () => { setOpen(false); setTyped(""); };

  return (
    <>
      <div className="rv-acts">
        <Button variant="danger" icon="undo" onClick={() => setOpen(true)}>{t("button")}</Button>
      </div>
      <ConfirmDialog open={open} onClose={close} onConfirm={run} tone="er" confirmDisabled={!matches || !reasonOk}
        title={t("title", { ps: psNo })} description={t("body", { amount: amountText, name: instName })} confirmLabel={t("confirm")}>
        {oldDays !== null && oldDays > 30 && (
          <div className="msg wn" role="note"><Icon name="warn" /><div className="grow">{t("oldWarning", { days: String(oldDays) })}</div></div>
        )}
        <div className="rv-if">
          <div className="rv-k">{t("effect")}</div>
          <div className="tr"><span className="hint-l">{t("effectAvailable", { name: instName })}</span>
            <span className="tv"><span className="num">{availableNow} →</span> <span className="num">{availableAfter}</span></span></div>
          <p className="hint">{t("effectKept")}</p>
        </div>
        <div className="fl">
          <span className="flb" id={`rq-${id}`}>{t("quick")}</span>
          <div className="seg full rv-quick" role="group" aria-labelledby={`rq-${id}`}>
            {QUICK.map((k) => (
              <button key={k} type="button" className={quick === k ? "on" : ""} aria-pressed={quick === k}
                onClick={() => { setQuick(k); setReason(t(`reasons.${k}`)); }}>{t(`quickLabels.${k}`)}</button>
            ))}
          </div>
          <span className="hint">{t("quickHint")}</span>
        </div>
        <Field label={t("reason")} hint={t("reasonHint")} required id="reverse-reason">
          <Textarea rows={3} minLength={10} maxLength={300} value={reason} onChange={(e) => { setReason(e.target.value); setQuick(null); }} />
        </Field>
        <Field label={t("typePs", { ps: psNo })} hint={matches ? t("psOk") : t("psHint")} required id="reverse-ps">
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} maxLength={40}
            className="num" aria-invalid={typed !== "" && !matches ? true : undefined} />
        </Field>
      </ConfirmDialog>
    </>
  );
}
