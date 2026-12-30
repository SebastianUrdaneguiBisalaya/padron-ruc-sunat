import type { Localized } from "./lang.ts";

/** A text, a text with typed values, or a group of them. */
type Text = string | ((...values: never[]) => string) | { readonly [key: string]: Text };

/** Texts in every language. English sets the keys and values that the others must have. */
export function defineTexts<T extends { readonly [key: string]: Text }>(texts: {
  en: T;
  es: NoInfer<T>;
}): Localized<T> {
  return texts;
}
