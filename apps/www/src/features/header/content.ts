import type { Localized } from "@/shared/i18n";

interface HeaderContent {
  main: string;
  sections: readonly { id: string; name: string }[];
  deploy: string;
  language: string;
}

export const content: Localized<HeaderContent> = {
  es: {
    main: "Principal",
    sections: [
      { id: "features", name: "Funciones" },
      { id: "mcp", name: "MCP" },
      { id: "sdks", name: "SDK" },
      { id: "numbers", name: "Cifras" },
    ],
    deploy: "Desplegar",
    language: "Idioma",
  },
  en: {
    main: "Main",
    sections: [
      { id: "features", name: "Features" },
      { id: "mcp", name: "MCP" },
      { id: "sdks", name: "SDKs" },
      { id: "numbers", name: "Numbers" },
    ],
    deploy: "Deploy",
    language: "Language",
  },
};
