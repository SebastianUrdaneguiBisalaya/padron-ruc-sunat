export const langs = ["en", "es"] as const;

export type Lang = (typeof langs)[number];

/** A value for each language. */
export type Localized<T> = Record<Lang, T>;

export const defaultLang: Lang = "en";

/** The name of each language, written in that language. */
export const langNames: Localized<string> = { en: "English", es: "Español" };

export function isLang(value: unknown): value is Lang {
  return langs.some((lang) => lang === value);
}

/** The language that a browser prefers, from its Accept-Language header. */
export function preferredLang(acceptLanguage: string | null): Lang {
  let best: Lang = defaultLang;
  let bestQuality = 0;
  for (const entry of (acceptLanguage ?? "").split(",")) {
    const [tag = "", ...parameters] = entry.split(";").map((part) => part.trim().toLowerCase());
    const lang = tag.split("-")[0];
    const weight = parameters.find((parameter) => parameter.startsWith("q="));
    const quality = weight ? Number(weight.slice(2)) : 1;
    if (isLang(lang) && quality > bestQuality) {
      best = lang;
      bestQuality = quality;
    }
  }
  return best;
}
