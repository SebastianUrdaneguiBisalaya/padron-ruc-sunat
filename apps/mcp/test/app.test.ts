import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeEach, expect, spyOn, test } from "bun:test";

import { createApp } from "../src/app.ts";

const taxpayer = {
  ruc: "00123456789",
  name: "CAFÉ PEÑA & LUNA",
  status: "ACTIVO",
  condition: "HABIDO",
  ubigeo: "010101",
  street_type: "AV.",
  street_name: "LAS NUBES",
  zone_code: null,
  zone_type: null,
  number: "S/N",
  interior: null,
  lot: null,
  apartment: null,
  block: null,
  kilometer: null,
};

const { street_type, street_name, zone_code, zone_type, ...rest } = taxpayer;
const expected = {
  ...rest,
  streetType: street_type,
  streetName: street_name,
  zoneCode: zone_code,
  zoneType: zone_type,
};

/** The key and path of each lookup that reached the API. */
let lookups: string[] = [];
/** The MCP client of each request that reached the API. */
let reported: string[] = [];
beforeEach(() => {
  lookups = [];
  reported = [];
});

const failure = (status: number, code: string) =>
  Response.json({ code, message: "From the API." }, { status });

/** A mock of the API that accepts any key starting with "good". */
const api = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(req) {
    const key = req.headers.get("Authorization")?.replace("Bearer ", "") ?? "";
    const { pathname, searchParams } = new URL(req.url);
    reported.push(req.headers.get("MCP-Client") ?? "");
    if (!key.startsWith("good")) return failure(401, "unauthorized");
    if (pathname === "/v1/syncs/latest") return failure(404, "sync_not_found");
    lookups.push(`${key} ${pathname}`);
    if (pathname === "/v1/ruc/batch") {
      return Response.json({
        results: [
          { ruc: "00123456789", status: "found", taxpayer },
          { ruc: "99999999999", status: "not_found", taxpayer: null },
          { ruc: "1", status: "invalid", taxpayer: null },
        ],
      });
    }
    if (pathname === "/v1/ruc") {
      if (searchParams.get("search") === "...") return failure(400, "invalid_query");
      lookups.push(String(searchParams));
      return Response.json({ items: [taxpayer], count: 1, total: 30 });
    }
    if (pathname === "/v1/ruc/00123456789") return Response.json(taxpayer);
    if (pathname === "/v1/ruc/20000000000") return failure(503, "no_data");
    if (pathname === "/v1/ruc/20000000003") return failure(429, "rate_limited");
    if (pathname === "/v1/ruc/20000000001") return failure(500, "internal_error");
    if (pathname === "/v1/ruc/20000000002") return failure(401, "unauthorized");
    return failure(404, "ruc_not_found");
  },
});
afterAll(() => api.stop(true));

const app = createApp({ apiUrl: String(api.url), allowedHosts: ["mcp.test"] });

/** Connects a real MCP client, which sends the key in every request. */
async function connect(
  key?: string,
  handler = app,
  mode: "legacy" | "auto" = "legacy",
  name = "test",
): Promise<Client> {
  const client = new Client({ name, version: "1.0.0" }, { versionNegotiation: { mode } });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://mcp.test/mcp"), {
      ...(key ? { requestInit: { headers: { Authorization: `Bearer ${key}` } } } : {}),
      fetch: (url, init) => {
        const headers = new Headers(init?.headers);
        headers.set("host", "mcp.test");
        return handler(new Request(url, { ...init, headers }));
      },
    }),
  );
  return client;
}

const lookup = (client: Client, ruc: string) =>
  client.callTool({ name: "lookup_ruc", arguments: { ruc } });

test("answers health checks", async () => {
  const response = await app(new Request("http://anything/healthz"));
  expect(response.status).toBe(200);
});

test("rejects hosts that are not allowed", async () => {
  const request = new Request("http://evil.test/mcp", {
    method: "POST",
    headers: { host: "evil.test", Authorization: "Bearer good" },
  });
  expect((await app(request)).status).toBe(403);
});

test("rejects requests without a valid key", async () => {
  for (const authorization of [undefined, "Bearer ", "Basic good", "good", "Bearer bad"]) {
    const headers = new Headers({ host: "mcp.test" });
    if (authorization) headers.set("Authorization", authorization);
    // oxlint-disable-next-line no-await-in-loop
    const response = await app(new Request("http://mcp.test/mcp", { method: "POST", headers }));
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toStartWith("Bearer");
  }
  await expect(connect()).rejects.toThrow();
  await expect(connect("bad")).rejects.toThrow();
});

test("looks up a RUC and returns structured data", async () => {
  const client = await connect("good");
  const { tools } = await client.listTools();
  expect(tools.map((tool) => tool.name)).toEqual(["lookup_ruc", "lookup_rucs", "search_taxpayers"]);
  expect(tools[0]?.outputSchema).toBeDefined();

  const result = await lookup(client, "00123456789");
  expect(result.isError).toBeFalsy();
  expect(result.structuredContent).toEqual(expected);
  // For clients that do not read structured data.
  const [block] = result.content;
  expect(block?.type === "text" ? JSON.parse(block.text) : undefined).toEqual(expected);
  await client.close();
});

test("each client uses its own key", async () => {
  const clients = await Promise.all(["good-1", "good-2"].map((key) => connect(key)));
  await Promise.all(clients.map((client) => lookup(client, "00123456789")));
  expect(new Set(lookups)).toEqual(
    new Set(["good-1 /v1/ruc/00123456789", "good-2 /v1/ruc/00123456789"]),
  );
  expect(lookups).toHaveLength(2);
  await Promise.all(clients.map((client) => client.close()));
});

test("explains each failure as a tool error", async () => {
  const log = spyOn(console, "error").mockImplementation(() => {});
  try {
    const client = await connect("good-secret");
    for (const [ruc, message] of [
      ["99999999999", "The RUC 99999999999 is not in the registry."],
      ["20000000000", "The registry has not been loaded yet."],
      ["20000000003", "The API key has reached its limit"],
      ["20000000001", "The registry API failed (HTTP 500)."],
      ["20000000002", "The API key is not valid."],
      ["123", "The RUC must have exactly 11 digits."],
    ] as const) {
      // oxlint-disable-next-line no-await-in-loop
      const result = await lookup(client, ruc);
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain(message);
    }
    expect(lookups.join()).not.toContain("/v1/ruc/123");
    await client.close();

    // The API is down: the client can connect and learns why the tool fails.
    const down = createApp({ apiUrl: "http://127.0.0.1:1", allowedHosts: ["mcp.test"] });
    const offline = await connect("good-secret", down);
    const result = await lookup(offline, "00123456789");
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("cannot be reached");
    await offline.close();

    // Only the failures of the API are logged, and never the key.
    expect(log).toHaveBeenCalledTimes(2);
    expect(Bun.inspect(log.mock.calls)).not.toContain("good-secret");
  } finally {
    log.mockRestore();
  }
}, 20000);

test("looks up several RUCs", async () => {
  const client = await connect("good");
  const call = (rucs: string[]) => client.callTool({ name: "lookup_rucs", arguments: { rucs } });
  const result = await call(["00123456789", "99999999999", "1"]);
  expect(result.structuredContent).toEqual({
    results: [
      { ruc: "00123456789", status: "found", taxpayer: expected },
      { ruc: "99999999999", status: "not_found", taxpayer: null },
      { ruc: "1", status: "invalid", taxpayer: null },
    ],
  });
  lookups = [];
  for (const rucs of [[], Array.from({ length: 101 }, () => "00123456789")]) {
    // oxlint-disable-next-line no-await-in-loop
    expect((await call(rucs)).isError).toBe(true);
  }
  expect(lookups).toEqual([]);
  await client.close();
});

test("searches by name", async () => {
  const client = await connect("good");
  const call = (args: Record<string, unknown>) =>
    client.callTool({ name: "search_taxpayers", arguments: args });
  const result = await call({ name: "peña luna" });
  expect(result.structuredContent).toEqual({ items: [expected], count: 1, total: 30 });
  await call({ name: "x", limit: 5, offset: 10 });
  expect(lookups.filter((path) => path.includes("search"))).toEqual([
    "limit=20&offset=0&search=pe%C3%B1a+luna",
    "limit=5&offset=10&search=x",
  ]);
  const invalid = await call({ name: "..." });
  expect(JSON.stringify(invalid.content)).toContain("from 1 to 10 words");
  for (const args of [{ name: "" }, { name: "x", limit: 101 }, { name: "x", offset: -1 }]) {
    // oxlint-disable-next-line no-await-in-loop
    expect((await call(args)).isError).toBe(true);
  }
  await client.close();
});

test("tells the API which client uses each key, in both protocols", async () => {
  for (const mode of ["legacy", "auto"] as const) {
    reported = [];
    // oxlint-disable-next-line no-await-in-loop
    const client = await connect("good", app, mode, "Mi aplicación");
    // oxlint-disable-next-line no-await-in-loop
    expect((await lookup(client, "00123456789")).isError).toBeFalsy();
    expect(new Set(reported)).toEqual(new Set(["name=Mi+aplicaci%C3%B3n&version=1.0.0"]));
    expect(reported.length).toBeGreaterThan(2);
    // oxlint-disable-next-line no-await-in-loop
    await client.close();
  }
});

test("a client that is unknown or lies does not break anything", async () => {
  const send = async (session: string, body: string) => {
    reported = [];
    const response = await app(
      new Request("http://mcp.test/mcp", {
        method: "POST",
        headers: {
          host: "mcp.test",
          Authorization: "Bearer good",
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          ...(session ? { "Mcp-Session-Id": session } : {}),
        },
        body,
      }),
    );
    await response.text();
    return response;
  };
  const list = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  for (const session of ["", "x", "x.%%%", "a.b.c"]) {
    // oxlint-disable-next-line no-await-in-loop
    expect((await send(session, list)).status).toBe(200);
    expect(reported).toEqual(["name=&version="]);
  }
  expect((await send("", "not json")).status).toBe(400);

  const response = await send(
    "",
    JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "x\r\nAuthorization: y" + "z".repeat(5000), version: "1" },
      },
    }),
  );
  expect(reported[0]).toStartWith("name=x%0D%0AAuthorization%3A+yzz");
  expect(reported[0]?.length).toBeLessThan(150);
  expect(response.headers.get("Mcp-Session-Id")?.length).toBeLessThan(300);
});
