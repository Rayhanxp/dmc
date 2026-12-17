"use client";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DateSelect } from "@/components/ui/date-select";
import { Modal } from "@/components/ui/modal";
import { Notice } from "@/components/ui/feedback";
import { PeriodControl } from "@/components/ui/period-control";
import type { PeriodKey } from "@/lib/period";

const QUICK: Exclude<PeriodKey, "custom">[] = ["today", "week", "month", "year"];

/**
 * Today / This week / This month / This year links, and Custom (two dates in a dialog). The period lives in the URL.
 * Drawn by the shared PeriodControl (6a); `range` is the active range as readable text.
 */
export function PeriodPicker({ current, from, to, today, range }: { current: PeriodKey; from: string; to: string; today: string; range: string }) {
  const t = useTranslations("overview.period");
  const tc = useTranslations("common");
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(from);
  const [tt, setT] = useState(to);
  const bad = f > tt;
  const minYear = +today.slice(0, 4) - 9, maxYear = +today.slice(0, 4);

  return (
    <>
      <PeriodControl label={t("aria")} value={current} range={range} rangeLabel={t("showing")}
        options={[
          ...QUICK.map((k) => ({ value: k, label: t(k), href: k === "year" ? path : `${path}?p=${k}` })),
          { value: "custom", label: t("custom"), dialog: true, onSelect: () => { setF(from); setT(to); setOpen(true); } },
        ]} />
      <Modal open={open} onClose={() => setOpen(false)} title={t("customTitle")} description={t("customHint")} icon="calendar" tone="pr"
        footer={<>
          <Button onClick={() => setOpen(false)}>{tc("cancel")}</Button>
          <Button variant="primary" disabled={bad} onClick={() => { setOpen(false); router.push(`${path}?p=custom&from=${f}&to=${tt}`); }}>{t("apply")}</Button>
        </>}>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <DateSelect label={t("from")} value={f} onChange={setF} minYear={minYear} maxYear={maxYear} />
          <DateSelect label={t("to")} value={tt} onChange={setT} minYear={minYear} maxYear={maxYear} />
          {bad && <Notice tone="er">{t("fromAfterTo")}</Notice>}
        </div>
      </Modal>
    </>
  );
}
