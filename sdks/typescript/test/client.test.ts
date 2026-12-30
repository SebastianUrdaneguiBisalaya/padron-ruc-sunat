import { test, expect } from "bun:test";

import { Client, APIError, InvalidRUCError, NetworkError, NotFoundError } from "../src/index.ts";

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
    // As version 0.1.0 of the API answers.
    const missing = {
      requestsPerMinute: null,
      expiresAt: null,
      owner: null,
      createdAt: null,
      lastUsedAt: null,
      revokedAt: null,
    };
    expect(await client.listKeys()).toEqual([{ ...key, ...missing }]);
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

const row = {
  ruc: "00123456789",
  name: "Demo",
  status: "ACTIVO",
  condition: null,
  ubigeo: null,
  street_type: "AV.",
  street_name: null,
  zone_code: null,
  zone_type: null,
  number: null,
  interior: null,
  lot: null,
  apartment: null,
  block: null,
  kilometer: null,
};

test("look up several RUCs and retry", async () => {
  const rucs = ["00123456789", "99999999999", "x"];
  const results = [
    { ruc: rucs[0], status: "found", taxpayer: { ...row, extra: true }, extra: true },
    { ruc: rucs[1], status: "not_found", taxpayer: null },
    { ruc: rucs[2], status: "invalid", taxpayer: null },
  ];
  const received: unknown[] = [];
  let body: unknown = { results };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      if (req.method + new URL(req.url).pathname !== "POST/v1/ruc/batch")
        return new Response(null, { status: 404 });
      received.push(await req.json());
      if (received.length === 1) return new Response(null, { status: 503 });
      return Response.json(body);
    },
  });
  try {
    const client = new Client("reader", { baseUrl: String(server.url) });
    const [found, missing, invalid] = await client.lookupMany(rucs);
    expect(found).toMatchObject({ status: "found", taxpayer: { streetType: "AV." } });
    expect(missing).toEqual({ ruc: "99999999999", status: "not_found", taxpayer: null });
    expect(invalid).toEqual({ ruc: "x", status: "invalid", taxpayer: null });
    expect(received).toEqual([{ rucs }, { rucs }]);
    for (const wrong of [
      results.slice(1),
      [results[1], results[0], results[2]],
      [{ ...results[0], taxpayer: null }, results[1], results[2]],
      [{ ...results[0], taxpayer: { ...row, ruc: "11111111111" } }, results[1], results[2]],
    ]) {
      body = { results: wrong };
      // oxlint-disable-next-line no-await-in-loop
      const error: unknown = await client.lookupMany(rucs).catch((e: unknown) => e);
      expect(error).toMatchObject({ status: 200 });
    }
  } finally {
    await server.stop(true);
  }
});

test("list taxpayers in pages", async () => {
  const queries: string[] = [];
  let body: unknown = { items: [{ ...row, extra: true }], count: 1, total: 9, extra: true };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const url = new URL(req.url);
      if (url.pathname !== "/v1/ruc") return new Response(null, { status: 404 });
      queries.push(url.search);
      if (url.searchParams.get("limit") === "0")
        return Response.json({ code: "invalid_query", message: "Invalid." }, { status: 400 });
      return Response.json(body);
    },
  });
  try {
    const client = new Client("reader", { baseUrl: String(server.url) });
    const page = await client.listTaxpayers();
    expect(page).toMatchObject({ count: 1, total: 9 });
    expect(page.items[0]).toMatchObject({ ruc: "00123456789", streetType: "AV." });
    expect(page.items[0]).not.toHaveProperty("extra");
    await client.listTaxpayers({ limit: 10, offset: 0 });
    await client.listTaxpayers({ after: "00123456789" });
    await client.listTaxpayers({ search: "PEÑA & HIJOS" });
    const rejected: unknown = await client.listTaxpayers({ limit: 0 }).catch((e: unknown) => e);
    expect(rejected).toMatchObject({ status: 400, code: "invalid_query" });
    const malformed: unknown = await client.listTaxpayers({ after: "" }).catch((e: unknown) => e);
    expect(malformed).toBeInstanceOf(InvalidRUCError);
    expect(queries).toEqual([
      "",
      "?limit=10&offset=0",
      "?after=00123456789",
      "?search=PE%C3%91A+%26+HIJOS",
      "?limit=0",
    ]);
    body = { items: [row], count: 2, total: 9 };
    const invalid: unknown = await client.listTaxpayers().catch((e: unknown) => e);
    expect(invalid).toMatchObject({ status: 200 });
  } finally {
    await server.stop(true);
  }
});

const progress = {
  stage: "loading",
  percent: 41.7,
  bytes_received: 9,
  bytes_total: 9,
  rows_loaded: 7,
  rows_rejected: 2,
};

test("start a sync without retries and read the latest one", async () => {
  const running = {
    status: "running",
    started_at: "2026-12-28T11:00:00.123456Z",
    finished_at: null,
    rows_loaded: 0,
    rows_rejected: 0,
    error: null,
    progress,
    extra: true,
  };
  let posts = 0;
  let latest: unknown = {
    ...running,
    status: "failed",
    finished_at: "2026-12-28T11:05:00Z",
    error: "network down",
    progress: null,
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
      progress: {
        stage: "loading",
        percent: 41.7,
        bytesReceived: 9,
        bytesTotal: 9,
        rowsLoaded: 7,
        rowsRejected: 2,
      },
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

const event = (status: "running" | "succeeded") =>
  `data: ${JSON.stringify({
    status,
    started_at: "2026-12-28T11:00:00Z",
    finished_at: status === "running" ? null : "2026-12-28T11:05:00Z",
    rows_loaded: 0,
    rows_rejected: 0,
    error: null,
    progress: status === "running" ? progress : null,
  })}\n\n`;

/** Serves the nth connection, counting from 1, with `answer`. */
function watchServer(answer: (n: number, req: Request) => Response) {
  const state = { connections: 0 };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      if (
        new URL(req.url).pathname !== "/v1/syncs/latest/events" ||
        req.headers.get("Authorization") !== "Bearer reader"
      )
        return new Response(null, { status: 400 });
      return answer(++state.connections, req);
    },
  });
  return { server, state };
}

/** Sends the chunks and then stays silent. */
function silentAfter(chunks: string[], onCancel?: () => void) {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
    },
    cancel: () => onCancel?.(),
  });
}

test("watch a sync and reconnect until it ends", async () => {
  const running = event("running");
  const { server, state } = watchServer((n) => {
    // An event may arrive in pieces, and a stream may end half way.
    if (n === 1) return new Response(running + running.slice(0, 20));
    if (n === 2) return new Response(null, { status: 503 });
    if (n === 3)
      return new Response(silentAfter([": comment\n\n", running.slice(0, 30), running.slice(30)]));
    return new Response(running + event("succeeded") + running);
  });
  try {
    const client = new Client("reader", { baseUrl: String(server.url), timeoutMs: 300 });
    const statuses: string[] = [];
    for await (const sync of client.watchSync()) {
      statuses.push(sync.status);
      expect(sync.progress?.rowsLoaded).toBe(sync.status === "running" ? 7 : undefined);
    }
    expect(statuses).toEqual(["running", "running", "running", "succeeded"]);
    expect(state.connections).toBe(4);
  } finally {
    await server.stop(true);
  }
});

for (const [name, status, body, connections] of [
  ["there is no sync", 404, "", 1],
  ["the state is invalid", 200, "data: {}\n\n", 1],
  ["the stream is always empty", 200, "", 5],
] as const) {
  test(
    "watch fails when " + name,
    async () => {
      const { server, state } = watchServer(() => new Response(body, { status }));
      try {
        const client = new Client("reader", { baseUrl: String(server.url) });
        const error: unknown = await client
          .watchSync()
          .next()
          .catch((err: unknown) => err);
        expect(error).toBeInstanceOf(connections === 1 ? APIError : NetworkError);
        if (error instanceof APIError) expect(error.status).toBe(status);
        expect(state.connections).toBe(connections);
      } finally {
        await server.stop(true);
      }
    },
    15000,
  );
}

test("watch closes the connection when the caller stops", async () => {
  let cancelled = 0;
  const bothCancelled = Promise.withResolvers<void>();
  const onCancel = () => {
    if (++cancelled === 2) bothCancelled.resolve();
  };
  const { server, state } = watchServer(
    () => new Response(silentAfter([event("running")], onCancel)),
  );
  try {
    const client = new Client("reader", { baseUrl: String(server.url) });
    for await (const sync of client.watchSync()) {
      expect(sync.status).toBe("running");
      break;
    }
    const controller = new AbortController();
    const watching = (async () => {
      for await (const _ of client.watchSync(controller.signal)) controller.abort();
    })();
    const error: unknown = await watching.catch((err: unknown) => err);
    expect(error).toBe(controller.signal.reason);
    await bothCancelled.promise;
    expect(state.connections).toBe(2);
  } finally {
    await server.stop(true);
  }
});

test("usage of the keys", async () => {
  const id = "a".repeat(32);
  const key = {
    id,
    name: "demo",
    scope: "read",
    owner: "user-1",
    requests_per_minute: 60,
    expires_at: "2027-01-01T00:00:00Z",
    created_at: "2026-01-01T00:00:00Z",
    last_used_at: "2026-01-02T00:00:00Z",
    revoked_at: null,
  };
  const counts = { requests: 2, errors: 1, rucs: 3, average_latency_ms: 1.5 };
  const empty = { requests: 0, errors: 0, rucs: 0, average_latency_ms: null };
  const requests: string[] = [];
  let valid = true;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const { pathname, search } = new URL(req.url);
      requests.push(pathname + search + (await req.text()));
      if (req.method === "POST") return Response.json({ ...key, secret: "once" }, { status: 201 });
      if (pathname === "/v1/usage")
        return Response.json({ items: [{ key, ...counts }], count: valid ? 1 : 2, total: 9 });
      if (pathname !== "/v1/usage/" + id)
        return Response.json({ code: "key_not_found", message: "No key." }, { status: 404 });
      return Response.json({
        key,
        ...counts,
        operations: [{ operation: "lookup", ...counts }],
        points: valid ? [{ start: "2026-01-01T00:00:00-05:00", ...empty }] : null,
      });
    },
  });
  try {
    const client = new Client("owner", { baseUrl: String(server.url) });
    const want = {
      id,
      name: "demo",
      scope: "read",
      owner: "user-1",
      requestsPerMinute: 60,
      expiresAt: new Date("2027-01-01T00:00:00Z"),
      createdAt: new Date("2026-01-01T00:00:00Z"),
      lastUsedAt: new Date("2026-01-02T00:00:00Z"),
      revokedAt: null,
    } as const;
    const usage = { requests: 2, errors: 1, rucs: 3, averageLatencyMs: 1.5 };
    expect(
      await client.createKey("demo", "read", {
        owner: "user-1",
        requestsPerMinute: 60,
        expiresAt: new Date("2027-01-01T00:00:00Z"),
      }),
    ).toEqual({
      ...want,
      secret: "once",
    });
    const page = await client.listUsage({
      from: "2026-01-01",
      to: "2026-01-31",
      timezone: "America/Lima",
      owner: "user-1",
      limit: 1,
      offset: 0,
    });
    expect(page).toEqual({ items: [{ key: want, ...usage }], count: 1, total: 9 });
    const detail = await client.keyUsage(id, { interval: "hour" });
    expect(detail).toEqual({
      key: want,
      ...usage,
      operations: [{ operation: "lookup", ...usage }],
      points: [
        {
          start: new Date("2026-01-01T05:00:00Z"),
          requests: 0,
          errors: 0,
          rucs: 0,
          averageLatencyMs: null,
        },
      ],
    });
    expect(requests).toEqual([
      '/v1/keys{"name":"demo","scope":"read","owner":"user-1","requests_per_minute":60,"expires_at":"2027-01-01T00:00:00.000Z"}',
      "/v1/usage?from=2026-01-01&to=2026-01-31&timezone=America%2FLima&owner=user-1&limit=1&offset=0",
      "/v1/usage/" + id + "?interval=hour",
    ]);
    const missing: unknown = await client.keyUsage("b".repeat(32)).catch((err: unknown) => err);
    expect(missing).toBeInstanceOf(NotFoundError);
    valid = false;
    for (const call of [client.listUsage(), client.keyUsage(id)]) {
      // oxlint-disable-next-line no-await-in-loop
      expect(await call.catch((err: unknown) => err)).toBeInstanceOf(APIError);
    }
  } finally {
    await server.stop(true);
  }
});

test("list the MCP clients", async () => {
  const key = { id: "a".repeat(32), name: "demo", scope: "read" } as const;
  const paths: string[] = [];
  let count = 1;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const { pathname, search } = new URL(req.url);
      paths.push(pathname + search);
      const item = { name: "Assistant", version: null, last_used_at: "2026-01-01T00:00:00Z", key };
      return Response.json({ items: [item], count, total: 9 });
    },
  });
  try {
    const client = new Client("owner", { baseUrl: String(server.url) });
    const page = await client.listMcpClients({ owner: "ana", limit: 1, offset: 2 });
    expect(page).toMatchObject({ count: 1, total: 9 });
    expect(page.items[0]).toMatchObject({
      name: "Assistant",
      version: null,
      lastUsedAt: new Date("2026-01-01T00:00:00Z"),
      key,
    });
    count = 2;
    const error: unknown = await client.listMcpClients().catch((err: unknown) => err);
    expect(error).toBeInstanceOf(APIError);
    expect(paths).toEqual(["/v1/mcp-clients?owner=ana&limit=1&offset=2", "/v1/mcp-clients"]);
  } finally {
    await server.stop(true);
  }
});

test("history filters, member attribution and schedule", async () => {
  const state = {
    status: "running",
    started_at: "2026-12-28T11:00:00Z",
    finished_at: null,
    rows_loaded: 0,
    rows_rejected: 0,
    error: null,
    progress: null,
    actor: { source: "member", identity: "123" },
  };
  const plan = { expression: "0 6 * * *", timezone: "UTC", next_run: "2026-12-29T06:00:00Z" };
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === "/v1/syncs/schedule") {
        if (req.method === "PUT")
          expect(await req.json()).toEqual({
            expression: plan.expression,
            timezone: plan.timezone,
          });
        return Response.json(plan);
      }
      if (req.method === "POST") {
        expect(await req.json()).toEqual({ member: "123" });
        return Response.json(state, { status: 202 });
      }
      expect(Object.fromEntries(url.searchParams)).toEqual({
        from: "2026-12-28",
        to: "2026-12-29",
        offset: "2",
      });
      return Response.json({ items: [state], total: 3 });
    },
  });
  try {
    const client = new Client("owner", { baseUrl: String(server.url) });
    expect((await client.startSyncAs("123")).status).toBe("running");
    const page = await client.listSyncs({ from: "2026-12-28", to: "2026-12-29", offset: 2 });
    expect(page.items[0]?.actor.identity).toBe("123");
    const saved = await client.updateSyncSchedule(plan.expression, plan.timezone);
    expect(saved.nextRun).toEqual(new Date(plan.next_run));
    expect(await client.getSyncSchedule()).toEqual(saved);
  } finally {
    await server.stop(true);
  }
});
