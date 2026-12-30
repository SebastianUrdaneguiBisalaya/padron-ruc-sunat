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
      { id: "problem", name: "Problema" },
      { id: "inside", name: "Por dentro" },
      { id: "sdks", name: "SDK" },
      { id: "numbers", name: "Cifras" },
    ],
    deploy: "Desplegar",
    language: "Idioma",
  },
  en: {
    main: "Main",
    sections: [
      { id: "problem", name: "Problem" },
      { id: "inside", name: "Inside" },
      { id: "sdks", name: "SDKs" },
      { id: "numbers", name: "Numbers" },
    ],
    deploy: "Deploy",
    language: "Language",
  },
};
