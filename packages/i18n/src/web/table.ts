import { defineTexts } from "../texts.ts";

export const tableTexts = defineTexts({
  en: {
    loading: "Loading",
    range: (from: string, to: string, total: string) => `${from}–${to} of ${total}`,
    page: (page: string, pages: string) => `Page ${page} of ${pages}`,
    pages: "Pages",
    previous: "Previous page",
    next: "Next page",
    failed: "The data could not be loaded",
    retry: "Try again",
  },
  es: {
    loading: "Cargando",
    range: (from: string, to: string, total: string) => `${from}–${to} de ${total}`,
    page: (page: string, pages: string) => `Página ${page} de ${pages}`,
    pages: "Páginas",
    previous: "Página anterior",
    next: "Página siguiente",
    failed: "No se pudieron cargar los datos",
    retry: "Reintentar",
  },
});
