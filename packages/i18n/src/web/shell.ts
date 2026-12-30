import { defineTexts } from "../texts.ts";

export const shellTexts = defineTexts({
  en: {
    name: "RUC Lookup",
    description: "Look up Peruvian taxpayers and manage the service.",
    menu: "Menu",
    taxpayers: "Taxpayers",
    keys: "API keys",
    team: "Team",
    account: "Account",
    language: "Language",
    theme: "Theme",
    themes: { light: "Light", dark: "Dark", system: "System" },
    signOut: "Sign out",
  },
  es: {
    name: "Consulta de RUC",
    description: "Consulta contribuyentes del Perú y administra el servicio.",
    menu: "Menú",
    taxpayers: "Contribuyentes",
    keys: "Claves de API",
    team: "Equipo",
    account: "Cuenta",
    language: "Idioma",
    theme: "Tema",
    themes: { light: "Claro", dark: "Oscuro", system: "Del sistema" },
    signOut: "Cerrar sesión",
  },
});
