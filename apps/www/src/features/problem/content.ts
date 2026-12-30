import type { Localized } from "@/shared/i18n";

interface Path {
  title: string;
  description: string;
}

interface ProblemContent {
  title: string;
  page: Path;
  file: Path;
}

export const content: Localized<ProblemContent> = {
  es: {
    title: "Hay dos formas de obtener estos datos. Una se rompe a cada rato.",
    page: {
      title: "La página web de SUNAT",
      description:
        "Un RUC por visita y detrás de Cloudflare. Los scripts que la automatizan terminan bloqueados, y con ellos se detiene tu facturación o el registro de tus clientes.",
    },
    file: {
      title: "El archivo diario de SUNAT",
      description:
        "Todo el padrón, público y en una sola descarga: el padrón reducido. Este proyecto lo convierte en consultas que ya no dependen de que SUNAT esté disponible.",
    },
  },
  en: {
    title: "There are two ways to get this data. One keeps breaking.",
    page: {
      title: "The SUNAT web page",
      description:
        "One RUC per visit, behind Cloudflare. Scripts that automate it get stopped, and your invoicing or onboarding stops with them.",
    },
    file: {
      title: "The SUNAT daily file",
      description:
        "The full registry, public, in one download called padrón reducido. This project turns it into lookups that no longer depend on SUNAT being up.",
    },
  },
};
