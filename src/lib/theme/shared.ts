// Theme preference: "light" | "dark" | "system". Stored in a cookie so the server renders the right theme (no flash).
export const THEME_COOKIE = "kosh-theme";
export type ThemePref = "light" | "dark" | "system";
export const parseTheme = (v: string | undefined): ThemePref => (v === "light" || v === "dark" ? v : "system");
