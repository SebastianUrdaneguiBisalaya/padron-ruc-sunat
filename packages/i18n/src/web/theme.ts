import { defineTexts } from "../texts.ts";

export const themeTexts = defineTexts({
  en: {
    names: { light: "light", dark: "dark", system: "system" },
    change: (current: string, next: string) => `Theme: ${current}. Change to ${next}.`,
  },
  es: {
    names: { light: "claro", dark: "oscuro", system: "del sistema" },
    change: (current: string, next: string) => `Tema: ${current}. Cambiar a ${next}.`,
  },
});
