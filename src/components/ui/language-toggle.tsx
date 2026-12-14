"use client";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { setLanguage } from "@/actions/locale";
import { LOCALES, type Locale } from "@/i18n/config";
import { Icon } from "./icons";
import { useOptionalToast } from "./toast";

function useSwitch() {
  const current = useLocale() as Locale;
  const router = useRouter();
  const toast = useOptionalToast();
  const [pending, start] = useTransition();
  const choose = (l: Locale) => {
    if (l === current || pending) return;
    start(async () => {
      const r = await setLanguage(l);
      if (r.error) toast?.show({ tone: "er", title: r.error });
      router.refresh(); // re-render on the server in the new language, without a full reload
    });
  };
  return { current, pending, choose };
}

/** "বাংলা | EN" segmented switch: topbar (desktop/tablet) and the login page. Each label is in its own language. */
export function LanguageToggle() {
  const t = useTranslations("language");
  const { current, pending, choose } = useSwitch();
  return (
    <div className="seg" role="group" aria-label={t("change")} aria-busy={pending || undefined}>
      {LOCALES.map((l) => (
        <button key={l} type="button" lang={l} className={current === l ? "on" : ""} aria-pressed={current === l}
          disabled={pending} onClick={() => choose(l)}>
          {l === "bn" ? t("bn") : t("enShort")}
        </button>
      ))}
    </div>
  );
}

/** Radio items for the account menu and the phone "More" sheet (same look as the theme choices). */
export function LanguageChoices({ itemRole = "menuitemradio", className }: { itemRole?: "menuitemradio" | "radio"; className?: string }) {
  const t = useTranslations("language");
  const { current, pending, choose } = useSwitch();
  return (
    <>
      {LOCALES.map((l) => (
        <button key={l} type="button" role={itemRole} aria-checked={current === l} className={className} lang={l} disabled={pending}
          onClick={(e) => { e.stopPropagation(); choose(l); }}>
          <Icon name="language" />{t(l)}{current === l && <span className="chk"><Icon name="check" /></span>}
        </button>
      ))}
    </>
  );
}
