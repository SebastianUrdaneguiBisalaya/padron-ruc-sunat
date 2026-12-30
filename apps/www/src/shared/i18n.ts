import type { Lang } from "@peru-ruc-lookup/i18n";

export { defaultLang, isLang, langNames, langs } from "@peru-ruc-lookup/i18n";
export type { Lang, Localized } from "@peru-ruc-lookup/i18n";

export interface SectionProps {
  lang: Lang;
}
