import { defineTexts } from "../texts.ts";

export const emailTexts = defineTexts({
  en: {
    subject: "Your sign-in code",
    title: "Peruvian RUC Lookup",
    intro: "Use this code to sign in:",
    expiry: (minutes: number) => `It expires in ${minutes} minutes and works only once.`,
    ignore: "If you did not ask for it, ignore this email. Never share the code.",
    invitation: {
      subject: "You can enter Peruvian RUC Lookup",
      intro: "An administrator has invited you. Sign in with this same email address.",
      enter: "Sign in",
      expiry: (days: number) => `The invitation expires in ${days} days.`,
      ignore: "If you did not expect it, ignore this email.",
    },
  },
  es: {
    subject: "Tu código para iniciar sesión",
    title: "Consulta de RUC del Perú",
    intro: "Usa este código para iniciar sesión:",
    expiry: (minutes: number) => `Vence en ${minutes} minutos y sirve una sola vez.`,
    ignore: "Si no lo pediste, ignora este correo. Nunca compartas el código.",
    invitation: {
      subject: "Ya puedes entrar a Consulta de RUC del Perú",
      intro: "Un administrador te invitó. Inicia sesión con este mismo correo.",
      enter: "Iniciar sesión",
      expiry: (days: number) => `La invitación vence en ${days} días.`,
      ignore: "Si no la esperabas, ignora este correo.",
    },
  },
});
