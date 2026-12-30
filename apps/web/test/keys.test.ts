import { afterAll, expect, test } from "bun:test";

import {
  usagePeriod,
  keysSchema,
  clientsSchema,
  detailSchema,
} from "../src/features/keys/schemas.ts";
import { startPlatform } from "./platform.ts";

const timestamp = "2025-01-01T00:00:00Z";
const metrics = { requests: 8, errors: 2, rucs: 9, average_latency_ms: 4 };
const key = (index: number, owner: string | null) => ({
  id: index.toString(16).padStart(32, "0"),
  owner,
  name: "Service",
  scope: "read",
  created_at: timestamp,
  last_used_at: null,
  expires_at: index === 2 ? timestamp : null,
  requests_per_minute: null,
  revoked_at: index === 3 ? timestamp : null,
});
let keys: ReturnType<typeof key>[] = [];
let posted: unknown;
let deleted = "";
let query = new URLSearchParams();
const { ids, call, stop } = await startPlatform(async (request) => {
  const url = new URL(request.url);
  query = url.searchParams;
  const path = url.pathname;
  if (request.method === "POST") {
    posted = await request.json();
    return Response.json({ ...key(10, null), secret: "issued-once" }, { status: 201 });
  }
  if (request.method === "DELETE") {
    deleted = path;
    return new Response(null, { status: 204 });
  }
  if (path === "/v1/keys") return Response.json(keys.filter((item) => !item.revoked_at));
  if (path.startsWith("/v1/usage/")) {
    const found = keys.find((item) => path.endsWith(item.id));
    if (!found)
      return Response.json({ code: "key_not_found", message: "Missing" }, { status: 404 });
    return Response.json({
      key: found,
      ...metrics,
      operations: [],
      points: [{ ...metrics, start: timestamp }],
    });
  }
  const filtered = keys.filter((item) => !query.has("owner") || item.owner === query.get("owner"));
  const offset = Number(query.get("offset"));
  const items = filtered
    .slice(offset, offset + Number(query.get("limit")))
    .map((item) =>
      path === "/v1/usage"
        ? Object.assign({ key: item }, metrics)
        : { key: item, name: "Example", version: null, last_used_at: timestamp },
    );
  return Response.json({ items, total: filtered.length, count: items.length });
});
afterAll(stop);
keys = [
  key(1, ids.read),
  key(2, ids.write),
  key(3, ids.read),
  key(4, null),
  ...Array.from({ length: 101 }, (_, i) => key(100 + i, null)),
];

test.each(["keys", "keys/clients"])("%s enforces owner even with a forged filter", async (file) => {
  const result = await call(file, "GET", { as: "read", query: "?owner=" + ids.write });
  expect(query.get("owner")).toBe(ids.read);
  const schema = file === "keys" ? keysSchema : clientsSchema;
  const { items, total } = schema.parse(result.body);
  expect(total).toBe(2);
  expect(items.map((row) => row.key.owner)).toEqual([ids.read, ids.read]);
  const all = await call(file, "GET", { as: "admin" });
  expect(schema.parse(all.body).total).toBe(keys.length);
  const general = await call(file, "GET", {
    as: "admin",
    query: "?owner=general&state=active&page=6",
  });
  expect(schema.parse(general.body)).toMatchObject({ total: 102 });
  expect(general.body.items).toHaveLength(2);
});

test("revoked usage stays visible and expiration is separate", async () => {
  const revoked = await call("keys", "GET", { as: "read", query: "?state=revoked" });
  expect(revoked.body.items).toMatchObject([{ state: "revoked", requests: 8 }]);
  const expired = await call("keys", "GET", { as: "admin", query: "?state=expired" });
  expect(expired.body.items).toMatchObject([{ state: "expired", key: { owner: ids.write } }]);
});

test.each(["GET", "DELETE"])("%s hides someone else's and general keys", async (method) => {
  const foreign = await call("keys/[id]", method, { as: "read", params: { id: key(2, null).id } });
  const general = await call("keys/[id]", method, { as: "write", params: { id: key(4, null).id } });
  expect(foreign.status).toBe(404);
  expect(general.status).toBe(404);
  expect(deleted).toBe("");
});
test("members can read their own usage and revoke their keys", async () => {
  const params = { id: key(1, null).id };
  const result = await call("keys/[id]", "GET", { as: "read", params, query: "?range=today" });
  expect(query.get("interval")).toBe("hour");
  expect(query.get("timezone")).toBe("America/Lima");
  expect(detailSchema.parse(result.body).points[0]?.averageLatencyMs).toBe(4);
  expect((await call("keys/[id]", "DELETE", { as: "read", params })).status).toBe(204);
  expect(deleted).toBe("/v1/keys/" + params.id);
});

const body = { name: " App ", scope: "read" };
test("creation sends the owner, expiry and limit and returns only the secret", async () => {
  const result = await call("keys", "POST", {
    as: "write",
    body: { ...body, scope: "write", expires: "2099-03-01", limit: "50" },
  });
  expect(result).toEqual({ status: 200, body: { secret: "issued-once" } });
  expect(posted).toEqual({
    owner: ids.write,
    scope: "write",
    name: "App",
    requests_per_minute: 50,
    expires_at: "2099-03-02T04:59:59.000Z",
  });
  await call("keys", "POST", { as: "admin", body });
  expect(posted).toEqual({ name: "App", scope: "read" });
  await call("keys", "POST", { as: "admin", body: { ...body, owner: ids.read } });
  expect(posted).toEqual({ name: "App", scope: "read", owner: ids.read });
});

test("neither creator nor owner can exceed their scope", async () => {
  expect(
    (await call("keys", "POST", { as: "read", body: { ...body, scope: "write" } })).status,
  ).toBe(403);
  expect(
    (await call("keys", "POST", { as: "write", body: { ...body, owner: ids.read } })).status,
  ).toBe(403);
  expect(
    (
      await call("keys", "POST", {
        as: "admin",
        body: { ...body, owner: ids.read, scope: "write" },
      })
    ).status,
  ).toBe(403);
  expect(
    (await call("keys", "POST", { as: "admin", body: { ...body, owner: "missing" } })).status,
  ).toBe(404);
});

test.each([
  "from=2025-01-01&to=2026-01-01",
  "from=2025-02-29&to=2025-03-01",
  "from=2025-03-02&to=2025-03-01",
  "from=2025-01-01",
])("rejects invalid inclusive range %s", async (dates) => {
  const result = await call("keys/[id]", "GET", {
    as: "admin",
    params: { id: key(1, null).id },
    query: "?range=custom&" + dates,
  });
  expect(result.status).toBe(400);
});

test("calendar ranges use Lima dates, even across midnight UTC and leap days", () => {
  const now = new Date("2024-04-01T02:00:00Z");
  const period = (range: string) => usagePeriod(new URLSearchParams({ range }), now);
  expect(period("today")).toEqual({ from: "2024-03-31", to: "2024-03-31", interval: "hour" });
  expect(["1", "3", "6", "12"].map((range) => period(range).from)).toEqual([
    "2024-03-01",
    "2024-01-01",
    "2023-10-01",
    "2023-04-01",
  ]);
  expect(usagePeriod(new URLSearchParams("range=custom&from=2024-02-29&to=2025-02-28"))).toEqual({
    from: "2024-02-29",
    to: "2025-02-28",
  });
});
