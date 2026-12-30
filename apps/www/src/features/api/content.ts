import type { Localized } from "@/shared/i18n";

import type { EndpointId, Group, Scope } from "./endpoints";

interface ApiContent {
  title: string;
  contract: { before: string; link: string; after: string };
  groups: Record<Group, string>;
  columns: readonly [string, string, string];
  scopes: Record<Scope, string>;
  endpoints: Record<EndpointId, string>;
}

export const content: Localized<ApiContent> = {
  es: {
    title: "16 endpoints por recurso",
    contract: {
      before: "Todos descritos en un ",
      link: "contrato OpenAPI",
      after: ". La clave del propietario tiene permiso admin.",
    },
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
      series: "Muestra el uso de una clave en el tiempo",
      clients: "Lista los clientes MCP por clave",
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
    title: "16 endpoints by resource",
    contract: {
      before: "All described in an ",
      link: "OpenAPI contract",
      after: ". The owner key has admin access.",
    },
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
      series: "Track one key over time",
      clients: "List MCP clients by key",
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
