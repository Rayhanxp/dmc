"use client";
import { useTranslations } from "next-intl";
import { useId } from "react";

const pad = (n: number) => String(n).padStart(2, "0");
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/**
 * Date as three selects (day, month, year) with a visible group label. Month names come from the app's messages,
 * so the control follows the app language (the browser's own date picker follows the browser instead).
 * Value and onChange use "YYYY-MM-DD". A day past the month's end is moved to its last day.
 */
export function DateSelect({ label, value, onChange, minYear, maxYear, id }: {
  label: string; value: string; onChange: (v: string) => void; minYear: number; maxYear: number; id?: string;
}) {
  const t = useTranslations("months");
  const tu = useTranslations("ui");
  const auto = useId();
  const base = id ?? auto;
  const y = +value.slice(0, 4), m = +value.slice(5, 7), d = +value.slice(8, 10);
  const set = (ny: number, nm: number, nd: number) => onChange(`${ny}-${pad(nm)}-${pad(Math.min(nd, daysIn(ny, nm)))}`);
  const years = Array.from({ length: maxYear - minYear + 1 }, (_, i) => maxYear - i);
  return (
    <fieldset className="fl" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <legend style={{ padding: 0, marginBottom: 6, fontSize: 13, fontWeight: 500 }}>{label}</legend>
      <div className="dsel">
        <select className="in" id={`${base}-d`} aria-label={tu("day")} value={d} onChange={(e) => set(y, m, +e.target.value)}>
          {Array.from({ length: daysIn(y, m) }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
        </select>
        <select className="in" id={`${base}-m`} aria-label={tu("month")} value={m} onChange={(e) => set(y, +e.target.value, d)}>
          {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{t(`long${i + 1}` as "long1")}</option>)}
        </select>
        <select className="in y" id={`${base}-y`} aria-label={tu("year")} value={y} onChange={(e) => set(+e.target.value, m, d)}>
          {years.map((yy) => <option key={yy} value={yy}>{yy}</option>)}
        </select>
      </div>
    </fieldset>
  );
}
