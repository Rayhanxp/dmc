import type messages from "./messages/bn.json";
import type { Locale } from "./config";

// Typed keys: t("nav.ovreview") is a compile error. bn.json is the reference shape; a parity test keeps en.json identical.
declare module "next-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: typeof messages;
  }
}
