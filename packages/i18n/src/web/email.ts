import { defineTexts } from "../texts.ts";

export const emailTexts = defineTexts({
  en: {
    subject: "Your sign-in code",
    title: "Peruvian RUC Lookup",
    intro: "Use this code to sign in:",
    expiry: (minutes: number) => `It expires in ${minutes} minutes and works only once.`,
    ignore: "If you did not ask for it, ignore this email. Never share the code.",
  },
  es: {
    subject: "Tu código para iniciar sesión",
    title: "Consulta de RUC del Perú",
    intro: "Usa este código para iniciar sesión:",
    expiry: (minutes: number) => `Vence en ${minutes} minutos y sirve una sola vez.`,
    ignore: "Si no lo pediste, ignora este correo. Nunca compartas el código.",
  },
});
