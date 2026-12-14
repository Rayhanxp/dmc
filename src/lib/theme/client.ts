"use client";
import { THEME_COOKIE, type ThemePref } from "./shared";

/** Applies a theme at once (no reload) and remembers it for a year. */
export function applyTheme(pref: ThemePref) {
  const root = document.documentElement;
  if (pref === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", pref);
  document.cookie = `${THEME_COOKIE}=${pref}; path=/; max-age=31536000; samesite=lax`;
}

export function readTheme(): ThemePref {
  const a = document.documentElement.getAttribute("data-theme");
  return a === "light" || a === "dark" ? a : "system";
}

/** What the screen shows right now, after resolving "system". */
export function effectiveTheme(): "light" | "dark" {
  const p = readTheme();
  if (p !== "system") return p;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
