"use client";
import { useEffect, useState } from "react";
import { applyTheme, effectiveTheme, readTheme } from "@/lib/theme/client";
import type { ThemePref } from "@/lib/theme/shared";
import { Icon } from "./icons";

/** Topbar button: flips between light and dark (saved in the kosh-theme cookie). */
export function ThemeToggle() {
  const [dark, setDark] = useState<boolean | null>(null);
  useEffect(() => {
    setDark(effectiveTheme() === "dark");
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => setDark(effectiveTheme() === "dark");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const label = dark ? "লাইট মোড চালু করুন" : "ডার্ক মোড চালু করুন";
  return (
    <button type="button" className="ib" aria-label={label} title={label} aria-pressed={dark ?? undefined}
      onClick={() => { const next = !(dark ?? false); applyTheme(next ? "dark" : "light"); setDark(next); }}>
      <Icon name={dark ? "sun" : "moon"} />
    </button>
  );
}

const OPTIONS: { v: ThemePref; label: string; icon: "sun" | "moon" | "monitor" }[] = [
  { v: "light", label: "লাইট", icon: "sun" },
  { v: "dark", label: "ডার্ক", icon: "moon" },
  { v: "system", label: "সিস্টেম অনুযায়ী", icon: "monitor" },
];

/** Light / Dark / System radio items, for the user menu and the mobile "More" sheet. */
export function ThemeChoices({ itemRole = "menuitemradio", className }: { itemRole?: "menuitemradio" | "radio"; className?: string }) {
  const [pref, setPref] = useState<ThemePref | null>(null);
  useEffect(() => setPref(readTheme()), []);
  return (
    <>
      {OPTIONS.map((o) => (
        <button key={o.v} type="button" role={itemRole} aria-checked={pref === o.v} className={className}
          onClick={(e) => { e.stopPropagation(); applyTheme(o.v); setPref(o.v); }}>
          <Icon name={o.icon} />{o.label}{pref === o.v && <span className="chk"><Icon name="check" /></span>}
        </button>
      ))}
    </>
  );
}
