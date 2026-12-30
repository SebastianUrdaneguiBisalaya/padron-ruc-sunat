import type { Localized } from "@/shared/i18n";

interface PreviewContent {
  title: string;
  summary: string;
  caption: string;
}

export const content: Localized<PreviewContent> = {
  es: {
    title: "Revisa hasta 10,000 RUC de una sola vez",
    summary:
      "Pega tu lista de proveedores o sube un CSV en la plataforma web. Verás el nombre, el estado y la condición de cada uno, y cuáles son inválidos o no están en el padrón. Luego exporta todo a CSV.",
    caption: "La plataforma web, con contribuyentes ficticios",
  },
  en: {
    title: "Check up to 10,000 RUCs at once",
    summary:
      "Paste your supplier list or upload a CSV to the web platform. See the name, status and address condition of each one, and which are invalid or missing from the registry. Then export it all as CSV.",
    caption: "The web platform, with fictional taxpayers",
  },
};
