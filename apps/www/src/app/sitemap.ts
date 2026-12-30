import type { MetadataRoute } from "next";

import { langs } from "@/shared/i18n";
import { languagePaths, siteUrl } from "@/shared/seo";

export default function sitemap(): MetadataRoute.Sitemap {
  const languages = Object.fromEntries(
    langs.map((lang) => [lang, new URL(languagePaths[lang], siteUrl).href]),
  );
  return langs.map((lang) => ({
    url: new URL(languagePaths[lang], siteUrl).href,
    alternates: { languages },
  }));
}
