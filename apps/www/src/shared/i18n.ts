export const langs = ["en", "es"] as const;

export type Lang = (typeof langs)[number];

/** A value for each language. */
export type Localized<T> = Record<Lang, T>;

export interface SectionProps {
  lang: Lang;
}

export const defaultLang: Lang = "en";

export function isLang(value: string): value is Lang {
  return langs.some((lang) => lang === value);
}
