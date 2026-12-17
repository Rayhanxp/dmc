"use client";
import { useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { recordPayment, type PaymentResult } from "@/actions/payments";
import { Button } from "@/components/ui/button";
import { Field, Input, MoneyInput, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { feeName } from "@/components/school/class-name";
import { formatMonth } from "@/i18n/format";
import type { Locale } from "@/i18n/config";
import { compareMoney, formatBDTFixed, fromPaisa, subMoney, sumMoney, toPaisa } from "@/lib/money";
import type { CollectItem, CollectOptions } from "@/lib/collect-data";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/payment-methods";

// Collect fee — steps 2 and 3 of design/IA-Collect.dc.html. Tick what is being paid (all by default), the amount is
// prefilled with the ticked total and may be lowered (partial); it is spread oldest month first. The "Pay now" column
// and the receipt preview show that spread; SQL (record_payment, 023) does the same allocation and is the only
// writer. Money is decimal text / BigInt paisa here, never a float.

type Inst = { name: string; address: string | null; phone: string | null };
const PREVIEW_LINES = 8;

/** Spread `amount` over the ticked items oldest first (the same order SQL uses). */
export function allocate(items: CollectItem[], ticked: Set<string>, amount: string): Map<string, string> {
  const out = new Map<string, string>();
  let left = toPaisa(amount) ?? 0n;
  for (const i of items) {
    if (!ticked.has(i.id) || left <= 0n) continue;
    const owe = toPaisa(i.outstanding) ?? 0n;
    const take = left < owe ? left : owe;
    out.set(i.id, fromPaisa(take)); left -= take;
  }
  return out;
}

export function CollectForm({ data, inst, today, lead }: { data: CollectOptions; inst: Inst; /** "16 Dec 2026" */ today: string;
  /** step 1 and the summary cards (server-rendered), shown at the top of the same card */ lead?: ReactNode }) {
  const t = useTranslations("collect");
  const tm = useTranslations("collect.method");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const items = data.items;
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(items.map((i) => i.id)));
  const [amountRaw, setAmountRaw] = useState<string | null>(null); // null = follow the ticked total
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [requestId] = useState(() => crypto.randomUUID()); // one per page: a double click or a retry is one payment
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<PaymentResult>({});

  const tickedTotal = useMemo(() => sumMoney(items.filter((i) => ticked.has(i.id)).map((i) => i.outstanding)), [items, ticked]);
  const amount = amountRaw ?? tickedTotal;
  const amountOk = /^\d{1,8}(\.\d{1,2})?$/.test(amount.trim()) && compareMoney(amount, 0) > 0;
  const over = amountOk && compareMoney(amount, tickedTotal) > 0;
  const spread = useMemo(() => (amountOk && !over ? allocate(items, ticked, amount) : new Map<string, string>()), [items, ticked, amount, amountOk, over]);
  const allTicked = ticked.size === items.length;
  const remaining = amountOk && !over ? subMoney(data.totals.outstanding, amount) : data.totals.outstanding;

  const toggle = (id: string) => { setTicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }); setAmountRaw(null); setRes({}); };
  const payAll = () => { setTicked(new Set(items.map((i) => i.id))); setAmountRaw(null); setRes({}); };
  const label = (i: CollectItem) => feeName(i, locale);
  const period = (i: CollectItem) => (i.frequency === "opening_balance" ? t("previousBalance") : formatMonth(i.period.slice(0, 7), locale));

  async function submit(allowRepeat = false) {
    if (busy) return;
    setBusy(true); if (!allowRepeat) setRes({});
    try {
      const r = await recordPayment({
        studentId: data.student.id, amount: amount.trim(), method, reference, note, requestId,
        obligations: allTicked ? undefined : [...ticked], allowRepeat,
      });
      if (r.id) { router.push(`/collect/${r.id}?new=1`); return; }
      setRes(r);
    } catch (e) {
      console.error(e);
      setRes({ error: tc("genericError") as PaymentResult["error"] });
    } finally { setBusy(false); }
  }

  const disabled = busy || ticked.size === 0 || !amountOk || over;
  const shown = items.filter((i) => spread.has(i.id));

  return (
    <div className="co-grid">
      <form className="cd co-main" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} aria-busy={busy}>
        {lead}
        <div className="co-step">
          <div className="co-hd"><h2 className="co-t">{t("step2")}</h2><span className="hint">{t("step2Hint")}</span></div>
          <div className="co-tools">
            <Button size="sm" onClick={payAll} disabled={busy || allTicked}>{t("payAll", { amount: formatBDTFixed(data.totals.outstanding) })}</Button>
            <span className="hint num">{t("tickedCount", { count: ticked.size, total: items.length })}</span>
          </div>
          <div className="co-tbl" role="group" aria-label={t("step2")}>
            <div className="co-row co-head" aria-hidden="true">
              <span /><span>{t("colFee")}</span><span className="ta-r">{t("colDue")}</span><span className="ta-r">{t("colPayNow")}</span>
            </div>
            {items.map((i) => {
              const on = ticked.has(i.id);
              const now = spread.get(i.id);
              const part = now !== undefined && compareMoney(now, i.outstanding) < 0;
              return (
                <label key={i.id} className={`co-row ${on ? "on" : ""}`}>
                  <input type="checkbox" checked={on} onChange={() => toggle(i.id)} disabled={busy} />
                  <span className="co-fee"><b>{label(i)}</b>
                    <span className="hint">{period(i)}{compareMoney(i.paid, 0) > 0 ? ` · ${t("partPaid", { amount: formatBDTFixed(i.paid) })}` : ""}</span></span>
                  <span className="ta-r num nw">{formatBDTFixed(i.outstanding)}</span>
                  <span className={`ta-r num nw co-now ${now ? "" : "hint"}`}>{now ? formatBDTFixed(now) : "—"}{part && <span className="chip wn co-part">{t("part")}</span>}</span>
                </label>
              );
            })}
            <div className="co-row co-foot">
              <span /><span>{t("tickedTotal")}</span><span className="ta-r num nw">{formatBDTFixed(tickedTotal)}</span>
              <span className="ta-r num nw"><b>{amountOk && !over ? formatBDTFixed(amount) : "—"}</b></span>
            </div>
          </div>
        </div>

        <div className="co-step">
          <div className="co-hd"><h2 className="co-t">{t("step3")}</h2></div>
          {res.error && !res.duplicate && <Notice tone="er">{res.error}</Notice>}
          {res.duplicate && (
            <Notice tone="wn" action={<Button size="sm" variant="primary" onClick={() => void submit(true)} loading={busy}>{t("recordAnyway")}</Button>}>{res.error}</Notice>
          )}
          <div className="frow">
            <Field label={t("amount")} required error={res.fields?.amount ?? (over ? t("errors.overpayment") : undefined)}
              hint={t("amountHint", { amount: formatBDTFixed(tickedTotal) })}>
              <MoneyInput value={amount} onChange={(e) => { setAmountRaw(e.target.value); setRes({}); }} maxLength={11} disabled={busy} />
            </Field>
            <Field label={t("date")} hint={t("dateHint")}>
              <Input value={today} readOnly aria-readonly="true" tabIndex={-1} />
            </Field>
          </div>
          <fieldset className="fl">
            <legend className="flb">{t("methodLabel")}</legend>
            <div className="seg" role="radiogroup" aria-label={t("methodLabel")}>
              {PAYMENT_METHODS.map((m) => (
                <label key={m} className={`seg-o ${method === m ? "on" : ""}`}>
                  <input type="radio" name="method" value={m} checked={method === m} onChange={() => setMethod(m)} disabled={busy} />{tm(m)}
                </label>
              ))}
            </div>
          </fieldset>
          {method !== "cash" && (
            <Field label={t("reference")} optional error={res.fields?.reference} hint={t("referenceHint")}>
              <Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={60} autoComplete="off" disabled={busy} />
            </Field>
          )}
          <Field label={t("note")} optional error={res.fields?.note}>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={2} placeholder={t("notePlaceholder")} disabled={busy} />
          </Field>
          <div className="infob" role="note"><Icon name="shield" /><span>{t("safe")}</span></div>
          <div className="co-actions">
            <a className="bt" href={`/students/${data.student.id}`}>{tc("cancel")}</a>
            <Button variant="primary" type="submit" icon="check" loading={busy} disabled={disabled}>
              {t("record", { amount: amountOk && !over ? formatBDTFixed(amount) : "—" })}
            </Button>
          </div>
        </div>
      </form>

      <aside className="co-side" aria-label={t("preview")}>
        <div className="co-ph"><span className="lb">{t("preview")}</span><span className="hint">{t("previewHint")}</span></div>
        <div className="cd co-rcpt">
          <div className="co-rh">
            <div><b>{inst.name}</b>{inst.address && <div className="hint">{inst.address}</div>}{inst.phone && <div className="hint num">{inst.phone}</div>}</div>
            <div className="ta-r"><div className="lb">{t("feeReceipt")}</div><div className="hint num">{today}</div></div>
          </div>
          <div className="co-rh">
            <div><div className="hint">{t("receivedFrom")}</div><b>{data.student.name}</b><div className="hint num">{data.student.code}</div></div>
            <div className="ta-r"><div className="hint">{t("methodLabel")}</div><b>{tm(method)}</b>{reference && method !== "cash" && <div className="hint num">{reference}</div>}</div>
          </div>
          <ul className="plain co-rl">
            {shown.slice(0, PREVIEW_LINES).map((i) => (
              <li key={i.id} className="kv2"><span>{label(i)} · {period(i)}{compareMoney(spread.get(i.id)!, i.outstanding) < 0 ? ` (${t("part")})` : ""}</span>
                <span className="num nw">{formatBDTFixed(spread.get(i.id)!)}</span></li>
            ))}
            {shown.length > PREVIEW_LINES && <li className="kv2 hint"><span>{t("moreItems", { count: shown.length - PREVIEW_LINES })}</span><span /></li>}
            {shown.length === 0 && <li className="hint">{t("previewEmpty")}</li>}
          </ul>
          <div className="kv2 co-rt"><span>{t("totalPaid")}</span><b className="num nw">{amountOk && !over ? formatBDTFixed(amount) : "—"}</b></div>
          <div className="kv2"><span className="hint">{t("previousDues")}</span><span className="num nw">{formatBDTFixed(data.totals.outstanding)}</span></div>
          <div className="kv2"><span className="hint">{t("currentDues")}</span><span className="num nw due">{formatBDTFixed(remaining)}</span></div>
        </div>
        <p className="hint">{t("afterSave")}</p>
      </aside>
    </div>
  );
}
