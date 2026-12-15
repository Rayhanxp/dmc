"use client";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { applyTheme, effectiveTheme, readTheme } from "@/lib/theme/client";
import type { ThemePref } from "@/lib/theme/shared";
import { Icon } from "./icons";

/** Topbar button: flips between light and dark (saved in the kosh-theme cookie). */
export function ThemeToggle() {
  const t = useTranslations("theme");
  const [dark, setDark] = useState<boolean | null>(null);
  useEffect(() => {
    setDark(effectiveTheme() === "dark");
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => setDark(effectiveTheme() === "dark");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const label = dark ? t("toLight") : t("toDark");
  return (
    <button type="button" className="ib" aria-label={label} title={label} aria-pressed={dark ?? undefined}
      onClick={() => { const next = !(dark ?? false); applyTheme(next ? "dark" : "light"); setDark(next); }}>
      <Icon name={dark ? "sun" : "moon"} />
    </button>
  );
}

const OPTIONS: { v: ThemePref; icon: "sun" | "moon" | "monitor" }[] = [
  { v: "light", icon: "sun" },
  { v: "dark", icon: "moon" },
  { v: "system", icon: "monitor" },
];

/** Light / Dark / System radio items, for the user menu and the mobile "More" sheet. */
export function ThemeChoices({ itemRole = "menuitemradio", className }: { itemRole?: "menuitemradio" | "radio"; className?: string }) {
  const t = useTranslations("theme");
  const [pref, setPref] = useState<ThemePref | null>(null);
  useEffect(() => setPref(readTheme()), []);
  return (
    <>
      {OPTIONS.map((o) => (
        <button key={o.v} type="button" role={itemRole} aria-checked={pref === o.v} className={className}
          onClick={(e) => { e.stopPropagation(); applyTheme(o.v); setPref(o.v); }}>
          <Icon name={o.icon} />{t(o.v)}{pref === o.v && <span className="chk"><Icon name="check" /></span>}
        </button>
      ))}
    </>
  );
}

/** Light / Dark / System as a segmented control (Settings → Appearance). */
export function ThemeSegment() {
  const t = useTranslations("theme");
  const [pref, setPref] = useState<ThemePref | null>(null);
  useEffect(() => setPref(readTheme()), []);
  return (
    <div className="seg" role="group" aria-label={t("label")}>
      {OPTIONS.map((o) => (
        <button key={o.v} type="button" className={pref === o.v ? "on" : ""} aria-pressed={pref === o.v}
          onClick={() => { applyTheme(o.v); setPref(o.v); }}>{t(o.v)}</button>
      ))}
    </div>
  );
}
