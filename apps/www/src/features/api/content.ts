import type { Localized } from "@/shared/i18n";

import type { EndpointId, Group, Scope } from "./endpoints";

interface ApiContent {
  title: string;
  contract: { before: string; link: string; after: string };
  /** Name of the list of groups. */
  index: string;
  groups: Record<Group, string>;
  columns: readonly [string, string, string];
  scopes: Record<Scope, string>;
  endpoints: Record<EndpointId, string>;
}

export const content: Localized<ApiContent> = {
  es: {
    title: "16 endpoints, un solo contrato",
    contract: {
      before:
        "Cada endpoint pide un permiso. Una clave write también puede leer, y la del propietario puede hacerlo todo. Los detalles están en el ",
      link: "contrato OpenAPI",
      after: ".",
    },
    index: "Recursos de la API",
    groups: {
      taxpayers: "Contribuyentes",
      syncs: "Sincronización",
      keys: "Claves",
      usage: "Uso",
      service: "Servicio",
    },
    columns: ["Endpoint", "Permiso", "Qué hace"],
    scopes: { read: "read", write: "write", admin: "admin", public: "público" },
    endpoints: {
      batch: "Consulta hasta 100 RUC",
      search: "Lista el padrón o busca por nombre",
      history: "Lista las sincronizaciones",
      schedule: "Muestra el horario y la próxima ejecución",
      updateSchedule: "Cambia el horario",
      usage: "Resume el uso por clave",
      series: "Muestra el uso de una clave a lo largo del tiempo",
      clients: "Lista los clientes MCP por clave",
      lookup: "Consulta un contribuyente",
      startSync: "Inicia una sincronización",
      latestSync: "Muestra el estado de la última sincronización",
      syncEvents: "Sigue una sincronización en vivo, por SSE",
      createKey: "Crea una clave",
      listKeys: "Lista las claves activas",
      revokeKey: "Revoca una clave",
      health: "Comprueba que el servicio responde",
    },
  },
  en: {
    title: "16 endpoints, one contract",
    contract: {
      before:
        "Each endpoint asks for a scope. A write key can also read, and the owner key can do everything. The details are in the ",
      link: "OpenAPI contract",
      after: ".",
    },
    index: "API resources",
    groups: {
      taxpayers: "Taxpayers",
      syncs: "Sync",
      keys: "Keys",
      usage: "Usage",
      service: "Service",
    },
    columns: ["Endpoint", "Scope", "What it does"],
    scopes: { read: "read", write: "write", admin: "admin", public: "public" },
    endpoints: {
      batch: "Check up to 100 RUCs",
      search: "Browse or search by name",
      history: "List past syncs",
      schedule: "Get the schedule and next run",
      updateSchedule: "Change the schedule",
      usage: "Summarize usage by key",
      series: "See the usage of one key over time",
      clients: "List MCP clients by key",
      lookup: "Look up a taxpayer",
      startSync: "Start a sync",
      latestSync: "Get the state of the last sync",
      syncEvents: "Follow a sync live, over SSE",
      createKey: "Create a key",
      listKeys: "List active keys",
      revokeKey: "Revoke a key",
      health: "Check that the service is up",
    },
  },
};
