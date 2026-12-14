import "server-only";
import { getTranslations } from "next-intl/server";
import type { ZodError } from "zod";
import { branded, type Msg } from "./msg";

/**
 * Zod schemas carry message KEYS ("validation.email"), never sentences. This turns the first issue into
 * text in the request's language. `{min}`/`{max}` come from the issue itself. Anything that is not a known
 * key (e.g. Zod's own default text) becomes validation.invalid, so untranslated text never reaches the UI.
 */
export async function zodMessage(err: ZodError): Promise<Msg> {
  const raw = await getTranslations("validation");
  const t = branded(raw);
  const issue = err.issues[0] as (ZodError["issues"][number] & { minimum?: unknown; maximum?: unknown }) | undefined;
  const key = issue?.message.startsWith("validation.") ? issue.message.slice("validation.".length) : "";
  if (!key || !raw.has(key as never)) return t("invalid");
  return t(key as never, { min: Number(issue?.minimum ?? 0), max: Number(issue?.maximum ?? 0) } as never);
}

/** Like zodMessage, but one message per field (the first issue of each top-level path), for forms that show errors inline. */
export async function zodFieldMessages(err: ZodError): Promise<Record<string, Msg>> {
  const raw = await getTranslations("validation");
  const t = branded(raw);
  const out: Record<string, Msg> = {};
  for (const issue of err.issues as (ZodError["issues"][number] & { minimum?: unknown; maximum?: unknown })[]) {
    const field = String(issue.path[0] ?? "");
    if (!field || out[field]) continue;
    const key = issue.message.startsWith("validation.") ? issue.message.slice("validation.".length) : "";
    out[field] = !key || !raw.has(key as never) ? t("invalid")
      : t(key as never, { min: Number(issue.minimum ?? 0), max: Number(issue.maximum ?? 0) } as never);
  }
  return out;
}
