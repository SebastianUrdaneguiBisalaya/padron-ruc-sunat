import { defineTexts } from "../texts.ts";

/** By the code that the platform answers. */
export const errorTexts = defineTexts({
  en: {
    invalid_schedule: "Check the five cron fields and the time zone.",
    unknown: "Something went wrong. Try again.",
    offline: "The platform does not answer. Check your connection.",
    forbidden: "Your role does not allow this.",
    invalid_request: "Check the values and try again.",
    rate_limited: "Too many requests. Wait a few seconds.",
    api_unavailable: "The API does not answer. Check that it is running.",
    no_data: "The registry is not loaded yet. Try again after the first sync.",
    not_found: "It no longer exists. Reload the page.",
    already_member: "This person is already in the team.",
    yourself: "You cannot change your own access.",
    last_admin: "The team needs at least one administrator.",
    configured_admin: "This administrator comes from the configuration of the server.",
    keys_not_revoked: "The API did not answer, so the change is not complete. Try again.",
    email_not_sent: "The invitation is valid, but the email was not sent. Copy the link.",
  },
  es: {
    invalid_schedule: "Revisa los cinco campos de cron y la zona horaria.",
    unknown: "Algo salió mal. Inténtalo otra vez.",
    offline: "La plataforma no responde. Revisa tu conexión.",
    forbidden: "Tu rol no permite hacer esto.",
    invalid_request: "Revisa los valores e inténtalo otra vez.",
    rate_limited: "Demasiadas consultas. Espera unos segundos.",
    api_unavailable: "La API no responde. Revisa que esté encendida.",
    no_data: "El padrón aún no está cargado. Inténtalo después de la primera sincronización.",
    not_found: "Ya no existe. Recarga la página.",
    already_member: "Esta persona ya está en el equipo.",
    yourself: "No puedes cambiar tu propio acceso.",
    last_admin: "El equipo necesita al menos un administrador.",
    configured_admin: "Este administrador viene de la configuración del servidor.",
    keys_not_revoked:
      "La API no respondió, así que el cambio no está completo. Inténtalo otra vez.",
    email_not_sent: "La invitación es válida, pero el correo no se envió. Copia el enlace.",
  },
});
