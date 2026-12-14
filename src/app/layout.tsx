import type { Metadata, Viewport } from "next";
import { bengali, inter } from "./fonts";
import { getThemePref } from "@/lib/theme/server";
import "./globals.css";

export const metadata: Metadata = { title: "Kosh", description: "Multi-institution financial management" };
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
  const pref = await getThemePref();
  return (
    <html lang="bn" data-theme={pref === "system" ? undefined : pref} className={`${inter.variable} ${bengali.variable}`} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
