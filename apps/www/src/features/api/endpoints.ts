export type Scope = "read" | "write" | "admin" | "public";
export const groups = ["taxpayers", "syncs", "keys", "usage", "service"] as const;
export type Group = (typeof groups)[number];
export const endpoints = [
  { id: "lookup", route: "GET /v1/ruc/{ruc}", scope: "read", group: "taxpayers" },
  { id: "batch", route: "POST /v1/ruc/batch", scope: "read", group: "taxpayers" },
  { id: "search", route: "GET /v1/ruc", scope: "read", group: "taxpayers" },
  { id: "history", route: "GET /v1/syncs", scope: "read", group: "syncs" },
  { id: "schedule", route: "GET /v1/syncs/schedule", scope: "read", group: "syncs" },
  { id: "updateSchedule", route: "PUT /v1/syncs/schedule", scope: "write", group: "syncs" },
  { id: "startSync", route: "POST /v1/syncs", scope: "write", group: "syncs" },
  { id: "latestSync", route: "GET /v1/syncs/latest", scope: "read", group: "syncs" },
  { id: "syncEvents", route: "GET /v1/syncs/latest/events", scope: "read", group: "syncs" },
  { id: "createKey", route: "POST /v1/keys", scope: "admin", group: "keys" },
  { id: "listKeys", route: "GET /v1/keys", scope: "admin", group: "keys" },
  { id: "revokeKey", route: "DELETE /v1/keys/{id}", scope: "admin", group: "keys" },
  { id: "usage", route: "GET /v1/usage", scope: "admin", group: "usage" },
  { id: "series", route: "GET /v1/usage/{id}", scope: "admin", group: "usage" },
  { id: "clients", route: "GET /v1/mcp-clients", scope: "admin", group: "usage" },
  { id: "health", route: "GET /healthz", scope: "public", group: "service" },
] as const;
export type EndpointId = (typeof endpoints)[number]["id"];
