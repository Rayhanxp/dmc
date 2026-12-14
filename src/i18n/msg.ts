// A user-facing message that has been through t(). Server action results use this type, so returning a raw
// string literal (an untranslated message) is a compile error: `{ error: "..." }` does not type-check.
declare const brand: unique symbol;
export type Msg = string & { readonly [brand]: "Msg" };

/** Wrap a next-intl translator so everything it returns is a Msg. Only translated text can become a Msg. */
export function branded<F extends (...args: never[]) => string>(t: F): (...args: Parameters<F>) => Msg {
  return t as unknown as (...args: Parameters<F>) => Msg;
}

/** Result shape for migrated server actions (forms). */
export type ActionResult = { error?: Msg; ok?: Msg };
