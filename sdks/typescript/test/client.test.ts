import { test, expect } from "bun:test";

import { Client, APIError, NetworkError } from "../src/index.ts";

test("manage keys and retry a throttled list", async () => {
  const key = { id: "a".repeat(32), scope: "write", name: "demo" } as const;
  let gets = 0;
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(req) {
      if (req.headers.get("Authorization") !== "Bearer owner")
        return new Response(null, { status: 401 });
      if (req.method === "POST") return Response.json({ ...key, secret: "once" }, { status: 201 });
      if (req.method === "DELETE" && new URL(req.url).pathname === "/v1/keys/" + key.id)
        return new Response(null, { status: 204 });
      if (++gets === 1) return new Response(null, { status: 429, headers: { "Retry-After": "0" } });
      return Response.json([{ ...key, extra: true }]);
    },
  });
  try {
    const client = new Client("owner", { baseUrl: String(server.url) });
    expect((await client.createKey("demo", "write")).secret).toBe("once");
    expect(await client.listKeys()).toEqual([key]);
    await client.revokeKey(key.id);
  } finally {
    await server.stop(true);
  }
});

for (const status of [401, 403, 503, 201, 0]) {
  test("create does not retry status " + status, async () => {
    let calls = 0;
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch() {
        calls++;
        if (!status) await Bun.sleep(250);
        return new Response(null, { status: status || 500 });
      },
    });
    try {
      const client = new Client("owner", { baseUrl: String(server.url), timeoutMs: 150 });
      const error: unknown = await client.createKey("demo", "read").catch((err: unknown) => err);
      expect(error).toBeInstanceOf(status ? APIError : NetworkError);
      if (error instanceof APIError) expect(error.status).toBe(status);
      expect(calls).toBe(1);
    } finally {
      await server.stop(true);
    }
  });
}

test("lookup maps nullable fields and preserves API errors", async () => {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      if (req.method !== "GET" || req.headers.get("Authorization") !== "Bearer reader")
        return new Response(null, { status: 401 });
      if (new URL(req.url).pathname === "/v1/ruc/00123456789")
        return Response.json({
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
          extra: true,
        });
      return Response.json({ code: "ruc_not_found", message: "RUC not found." }, { status: 404 });
    },
  });
  try {
    const client = new Client("reader", { baseUrl: String(server.url) });
    const row = await client.lookup("00123456789");
    expect(row.streetName).toBe("LAS NUBES");
    expect(row.lot).toBeNull();
    expect(row).not.toHaveProperty("street_name");
    expect(row).not.toHaveProperty("extra");
    const error: unknown = await client.lookup("99999999999").catch((err: unknown) => err);
    expect(error).toBeInstanceOf(APIError);
    if (error instanceof APIError) expect(error.status).toBe(404);
  } finally {
    await server.stop(true);
  }
});

test("start a sync without retries and read the latest one", async () => {
  const running = {
    status: "running",
    started_at: "2026-12-28T11:00:00.123456Z",
    finished_at: null,
    rows_loaded: 0,
    rows_rejected: 0,
    error: null,
    extra: true,
  };
  let posts = 0;
  let latest: unknown = {
    ...running,
    status: "failed",
    finished_at: "2026-12-28T11:05:00Z",
    error: "network down",
  };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const route = req.method + " " + new URL(req.url).pathname;
      if (route === "POST /v1/syncs")
        return Response.json(running, { status: [202, 409, 503][posts++] ?? 500 });
      if (route === "GET /v1/syncs/latest") return Response.json(latest);
      return new Response(null, { status: 404 });
    },
  });
  try {
    const client = new Client("writer", { baseUrl: String(server.url) });
    expect(await client.startSync()).toEqual({
      status: "running",
      startedAt: new Date("2026-12-28T11:00:00.123Z"),
      finishedAt: null,
      rowsLoaded: 0,
      rowsRejected: 0,
      error: null,
    });
    const conflict: unknown = await client.startSync().catch((err: unknown) => err);
    expect(conflict).toMatchObject({ status: 409 });
    const unavailable: unknown = await client.startSync().catch((err: unknown) => err);
    expect(unavailable).toMatchObject({ status: 503 });
    expect(posts).toBe(3);

    const last = await client.latestSync();
    expect(last.error).toBe("network down");
    expect(last.finishedAt).toEqual(new Date("2026-12-28T11:05:00Z"));
    latest = { status: "other" };
    const invalid: unknown = await client.latestSync().catch((err: unknown) => err);
    expect(invalid).toBeInstanceOf(APIError);
  } finally {
    await server.stop(true);
  }
});
