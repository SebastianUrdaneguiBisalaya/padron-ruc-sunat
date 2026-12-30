import type { Lang, Localized } from "./lang.ts";

const locales: Localized<string> = { en: "en-US", es: "es-PE" };

const numbers: Localized<Intl.NumberFormat> = {
  en: new Intl.NumberFormat(locales.en),
  es: new Intl.NumberFormat(locales.es),
};

const plurals: Localized<Intl.PluralRules> = {
  en: new Intl.PluralRules(locales.en),
  es: new Intl.PluralRules(locales.es),
};

export function formatNumber(lang: Lang, value: number): string {
  return numbers[lang].format(value);
}

interface DateOptions {
  /** Always explicit, because the server and the browser can be in different time zones. */
  timeZone: string;
  /** Adds the hour and the minutes. */
  time?: boolean;
}

export function formatDate(
  lang: Lang,
  value: Date | string,
  { timeZone, time = false }: DateOptions,
): string {
  return new Intl.DateTimeFormat(locales[lang], {
    dateStyle: "medium",
    ...(time && { timeStyle: "short" }),
    timeZone,
  }).format(new Date(value));
}

/** Chooses the word that agrees with a count. */
export function plural(lang: Lang, count: number, words: { one: string; other: string }): string {
  return plurals[lang].select(count) === "one" ? words.one : words.other;
}
