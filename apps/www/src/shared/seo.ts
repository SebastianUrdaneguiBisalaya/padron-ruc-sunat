import type { Metadata } from "next";

import type { Lang, Localized } from "@/shared/i18n";
import { links } from "@/shared/links";

const productionHost = process.env["VERCEL_PROJECT_PRODUCTION_URL"];

/** Public address of the page: SITE_URL, or the production domain when Vercel builds it. */
export const siteUrl = new URL(
  process.env["SITE_URL"] ??
    (productionHost ? `https://${productionHost}` : "http://localhost:3000"),
);

/** Public path of each language. English is the default one. */
export const languagePaths: Localized<string> = { en: "/", es: "/?lang=es" };

export const siteName = "Peru RUC Lookup";

const author = {
  name: "Sebastian Marat Urdanegui Bisalaya",
  url: "https://www.sebastianurdanegui.com",
};

interface Seo {
  title: string;
  description: string;
  keywords: string[];
  locale: string;
}

const seo: Localized<Seo> = {
  es: {
    title: "Peru RUC Lookup: API para consultar RUC de SUNAT",
    description:
      "API de código abierto para consultar RUC del Perú desde tu propio servidor. Usa el padrón reducido de SUNAT, SQLite y Docker, con SDK para TypeScript, Python y Go.",
    keywords: [
      "consulta RUC",
      "API RUC",
      "SUNAT",
      "padrón reducido",
      "RUC Perú",
      "SQLite",
      "Docker",
    ],
    locale: "es_PE",
  },
  en: {
    title: "Peru RUC Lookup: self-hosted API for SUNAT data",
    description:
      "Open source API to look up Peruvian taxpayers by RUC from your own server. Built on SUNAT's daily registry, SQLite and Docker, with TypeScript, Python and Go SDKs.",
    keywords: ["Peru RUC lookup", "RUC API", "SUNAT", "Peruvian taxpayers", "SQLite", "Docker"],
    locale: "en_US",
  },
};

export function buildMetadata(lang: Lang): Metadata {
  const { title, description, keywords, locale } = seo[lang];
  return {
    metadataBase: siteUrl,
    title,
    description,
    keywords,
    applicationName: siteName,
    authors: [author],
    creator: author.name,
    alternates: {
      canonical: languagePaths[lang],
      languages: { ...languagePaths, "x-default": languagePaths.en },
    },
    openGraph: {
      type: "website",
      siteName,
      title,
      description,
      url: languagePaths[lang],
      locale,
      alternateLocale: seo[lang === "es" ? "en" : "es"].locale,
    },
    twitter: { card: "summary_large_image", title, description },
    robots: { index: true, follow: true, googleBot: { "max-image-preview": "large" } },
  };
}

/** Describes the project to search engines, as JSON-LD. */
export function buildStructuredData(lang: Lang): string {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "SoftwareSourceCode",
    name: siteName,
    description: seo[lang].description,
    url: new URL(languagePaths[lang], siteUrl).href,
    image: new URL("/apple-icon.png", siteUrl).href,
    inLanguage: lang,
    codeRepository: links.repository,
    programmingLanguage: ["Go", "TypeScript", "Python"],
    license: "https://opensource.org/license/mit",
    author: { "@type": "Person", ...author },
  });
}
