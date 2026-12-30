import type { Localized } from "@/shared/i18n";

export const content: Localized<{ title: string; summary: string; caption: string }> = {
  es: {
    title: "Revisa hasta 10,000 RUC de una sola vez",
    summary:
      "Pega tu lista de proveedores o sube un CSV. Filtra los RUC inválidos, revisa el estado y la condición de cada contribuyente y descarga los resultados.",
    caption: "Vista de ejemplo con datos ficticios",
  },
  en: {
    title: "Check up to 10,000 RUCs at once",
    summary:
      "Paste your supplier list or upload a CSV. Filter for invalid RUCs, check each taxpayer’s status and address condition, then download the results.",
    caption: "Preview with fictional data",
  },
};
