export type Scope = "read" | "write" | "admin" | "public";

export type EndpointId =
  | "lookup"
  | "startSync"
  | "latestSync"
  | "syncEvents"
  | "createKey"
  | "listKeys"
  | "revokeKey"
  | "health";

export const endpoints: readonly { id: EndpointId; route: string; scope: Scope }[] = [
  { id: "lookup", route: "GET /v1/ruc/{ruc}", scope: "read" },
  { id: "startSync", route: "POST /v1/syncs", scope: "write" },
  { id: "latestSync", route: "GET /v1/syncs/latest", scope: "read" },
  { id: "syncEvents", route: "GET /v1/syncs/latest/events", scope: "read" },
  { id: "createKey", route: "POST /v1/keys", scope: "admin" },
  { id: "listKeys", route: "GET /v1/keys", scope: "admin" },
  { id: "revokeKey", route: "DELETE /v1/keys/{id}", scope: "admin" },
  { id: "health", route: "GET /healthz", scope: "public" },
];
