import type { Localized } from "@/shared/i18n";

import type { EndpointId, Scope } from "./endpoints";

interface ApiContent {
  title: string;
  contract: { before: string; link: string; after: string };
  columns: readonly [string, string, string];
  scopes: Record<Scope, string>;
  endpoints: Record<EndpointId, string>;
}

export const content: Localized<ApiContent> = {
  es: {
    title: "Ocho endpoints",
    contract: {
      before: "Todos descritos en un ",
      link: "contrato OpenAPI",
      after:
        ". Un servidor MCP opcional da la consulta a los asistentes de IA, cada uno con su propia clave.",
    },
    columns: ["Endpoint", "Permiso", "Qué hace"],
    scopes: { read: "read", write: "write", admin: "admin", public: "público" },
    endpoints: {
      lookup: "Consulta un contribuyente",
      startSync: "Inicia una sincronización",
      latestSync: "Estado de la última sincronización",
      syncEvents: "La sigue en vivo, por SSE",
      createKey: "Crea una clave",
      listKeys: "Lista las claves activas",
      revokeKey: "Revoca una clave",
      health: "Comprueba que está activa",
    },
  },
  en: {
    title: "Eight endpoints",
    contract: {
      before: "All described in an ",
      link: "OpenAPI contract",
      after: ". An optional MCP server gives AI assistants the lookup, with their own key.",
    },
    columns: ["Endpoint", "Scope", "What it does"],
    scopes: { read: "read", write: "write", admin: "admin", public: "public" },
    endpoints: {
      lookup: "Look up a taxpayer",
      startSync: "Start a sync",
      latestSync: "State of the last sync",
      syncEvents: "Follow it live, as SSE",
      createKey: "Create a key",
      listKeys: "List active keys",
      revokeKey: "Revoke a key",
      health: "Check that it runs",
    },
  },
};
