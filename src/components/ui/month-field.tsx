import { useTranslations } from "next-intl";

/** Year + month as two plain selects inside a labelled group: no browser date input, follows the app language, works without JS. */
export function MonthField({ label, prefix, value, minYear, maxYear }: { label: string; prefix: "f" | "t"; value: string; minYear: number; maxYear: number }) {
  const tm = useTranslations("months");
  const tu = useTranslations("ui");
  const y = +value.slice(0, 4), m = +value.slice(5, 7);
  return (
    <fieldset className="fl rp-month">
      <legend>{label}</legend>
      <div className="dsel">
        <select className="in" name={`${prefix}m`} aria-label={`${label} · ${tu("month")}`} defaultValue={m}>
          {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{tm(`long${i + 1}` as "long1")}</option>)}
        </select>
        <select className="in y" name={`${prefix}y`} aria-label={`${label} · ${tu("year")}`} defaultValue={y}>
          {Array.from({ length: maxYear - minYear + 1 }, (_, i) => maxYear - i).map((yy) => <option key={yy} value={yy}>{yy}</option>)}
        </select>
      </div>
    </fieldset>
  );
}
