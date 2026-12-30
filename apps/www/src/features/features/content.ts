import type { Localized } from "@/shared/i18n";

export const content: Localized<{ title: string; items: readonly [string, string][] }> = {
  es: {
    title: "Un mismo padrón para tu equipo y tus aplicaciones",
    items: [
      [
        "API HTTP",
        "Busca por nombre, recorre el padrón por páginas o consulta hasta 100 RUC por petición.",
      ],
      [
        "Plataforma web",
        "Invita a tu equipo, asigna roles y consulta o exporta listas de RUC en español o inglés.",
      ],
      [
        "Claves y consumo",
        "Limita las peticiones por minuto y define cuándo vence cada clave. Revisa su uso por operación y los clientes MCP que la usaron.",
      ],
      [
        "Servidor MCP",
        "Conecta tu asistente con una clave de lectura para consultar uno o varios RUC y buscar por razón social.",
      ],
      [
        "SDK",
        "Integra todas las operaciones en TypeScript, Python o Go con respuestas y errores tipados.",
      ],
      [
        "Sincronización",
        "Programa la actualización, iníciala cuando la necesites y sigue el avance en vivo. El historial conserva el resultado de cada ejecución.",
      ],
    ],
  },
  en: {
    title: "One registry for your team and your apps",
    items: [
      [
        "HTTP API",
        "Search by name, browse the registry by page or check up to 100 RUCs per request.",
      ],
      [
        "Web platform",
        "Invite your team, assign roles and check or export lists of RUCs in English or Spanish.",
      ],
      [
        "Keys and usage",
        "Set a request limit per minute and an expiry date for each key. See usage by operation and which MCP clients used the key.",
      ],
      [
        "MCP server",
        "Connect your assistant with a read key to check one or several RUCs and search by company name.",
      ],
      ["SDKs", "Use every operation in TypeScript, Python or Go with typed responses and errors."],
      [
        "Sync",
        "Schedule updates, start a sync on demand and follow its progress live. Check the history for the outcome of each run.",
      ],
    ],
  },
};
