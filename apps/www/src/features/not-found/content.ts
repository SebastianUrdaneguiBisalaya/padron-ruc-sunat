import type { Localized } from "@/shared/i18n";

interface NotFoundContent {
  title: string;
  summary: string;
  home: string;
}

export const content: Localized<NotFoundContent> = {
  es: {
    title: "Esta página no está en el padrón",
    summary: "La dirección no existe o cambió. Desde el inicio puedes llegar a todo lo demás.",
    home: "Ir al inicio",
  },
  en: {
    title: "This page is not in the registry",
    summary: "The address does not exist or has changed. You can reach everything else from home.",
    home: "Go to the home page",
  },
};
