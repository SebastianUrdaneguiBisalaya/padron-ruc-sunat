import type { Localized } from "@/shared/i18n";

interface HeroContent {
  title: string;
  summary: string;
  deploy: string;
  docs: string;
}

export const content: Localized<HeroContent> = {
  es: {
    title: "El padrón de SUNAT como una API que alojas tú",
    summary:
      "Consulta por RUC o razón social desde tu aplicación, la plataforma web o un asistente con MCP. Los datos salen del archivo diario de SUNAT, se guardan en SQLite en tu servidor y se actualizan solos.",
    deploy: "Desplegar con Docker",
    docs: "Documentación",
  },
  en: {
    title: "Peru's taxpayer registry as an API you host",
    summary:
      "Search by RUC or name from your app, the web platform or an MCP assistant. The data is SUNAT's own daily file, stored in SQLite on your server and refreshed on a schedule.",
    deploy: "Deploy with Docker",
    docs: "Documentation",
  },
};
