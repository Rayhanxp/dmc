import type { Metadata, Viewport } from "next";
import { bengali, inter } from "./fonts";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { getThemePref } from "@/lib/theme/server";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return { title: t("appName"), description: t("appDescription") };
}
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F5F6FA" },
    { media: "(prefers-color-scheme: dark)", color: "#0A0F1F" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The theme is rendered on the server from the cookie, so there is no flash. "system" leaves the attribute off
  // and the CSS follows prefers-color-scheme.
  const [pref, locale] = await Promise.all([getThemePref(), getLocale()]);
  return (
    <html lang={locale} data-theme={pref === "system" ? undefined : pref} className={`${inter.variable} ${bengali.variable}`} suppressHydrationWarning>
      {/* Client components get the current language's messages only (next-intl passes them from here). */}
      <body><NextIntlClientProvider>{children}</NextIntlClientProvider></body>
    </html>
  );
}
