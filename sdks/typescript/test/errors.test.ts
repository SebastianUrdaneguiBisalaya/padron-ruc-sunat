import { afterEach, expect, test } from "bun:test";
import { inspect } from "node:util";

import {
  APIError,
  Client,
  type ClientOptions,
  ForbiddenError,
  InvalidRUCError,
  NetworkError,
  NotFoundError,
  UnauthorizedError,
} from "../src/index.ts";

const ruc = "00123456789";
let stop: (() => Promise<void>) | undefined;
afterEach(async () => {
  await stop?.();
  stop = undefined;
});

/** Serves the nth request, counting from 1, with `answer`. */
function serve(
  answer: (n: number, req: Request) => Response | Promise<Response>,
  options?: ClientOptions,
) {
  const calls = { count: 0 };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (req) => answer(++calls.count, req),
  });
  stop = () => server.stop(true);
  return { client: new Client("top-secret", { baseUrl: String(server.url), ...options }), calls };
}

const failure = (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => undefined,
    (error: unknown) => error,
  );

for (const [status, code, type] of [
  [401, "unauthorized", UnauthorizedError],
  [403, "forbidden", ForbiddenError],
  [404, "ruc_not_found", NotFoundError],
  [404, "sync_not_found", NotFoundError],
  [404, "route_not_found", APIError],
  [409, "sync_running", APIError],
  [400, "invalid_ruc", InvalidRUCError],
] as const) {
  test(`${status} ${code} is a typed error and is not retried`, async () => {
    const { client, calls } = serve(() =>
      Response.json({ code, message: "For people.", extra: 1 }, { status }),
    );
    const errors = [
      await failure(client.lookup(ruc)),
      await failure(client.startSync()),
      await failure(client.watchSync().next()),
    ];
    for (const error of errors) {
      expect(error).toBeInstanceOf(type);
      expect(error).toMatchObject({ name: type.name, message: "For people." });
      if (type === InvalidRUCError) expect(error).not.toBeInstanceOf(APIError);
      else expect(error).toMatchObject({ status, code });
    }
    expect(calls.count).toBe(errors.length);
  });
}

for (const [status, body, type] of [
  [401, "", UnauthorizedError],
  [404, "<html>", APIError],
  [404, '{"code":5}', APIError],
  [200, "<html>", APIError],
  [302, "", APIError],
] as const) {
  test(`${status} with the body "${body}" has no code`, async () => {
    const { client, calls } = serve(() => new Response(body, { status }));
    const error = await failure(client.lookup(ruc));
    expect(error).toMatchObject({ name: type.name, status, code: null });
    expect(calls.count).toBe(1);
  });
}

test("a malformed RUC is not sent", async () => {
  const { client, calls } = serve(() => new Response());
  const errors = await Promise.all(
    ["", "123", "0012345678a", "001234567890", "００１２３４５６７８９"].map((value) =>
      failure(client.lookup(value)),
    ),
  );
  for (const error of errors) expect(error).toBeInstanceOf(InvalidRUCError);
  expect(calls.count).toBe(0);
});

test("idempotent requests are retried, up to 3 attempts", async () => {
  const { client, calls } = serve((n) =>
    n <= 2 ? new Response(null, { status: n === 1 ? 429 : 500 }) : Response.json([]),
  );
  expect(await client.listKeys()).toEqual([]);
  expect(calls.count).toBe(3);
  await stop?.();

  const down = serve(() => Response.json({ code: "no_data", message: "Wait." }, { status: 503 }));
  const error = await failure(down.client.revokeKey("a".repeat(32)));
  expect(error).toMatchObject({ name: "APIError", status: 503, code: "no_data" });
  expect(down.calls.count).toBe(3);
});

test("Retry-After is honoured, unless it is longer than the timeout", async () => {
  const { client, calls } = serve((n) =>
    n === 1
      ? new Response(null, { status: 503, headers: { "Retry-After": "1" } })
      : Response.json([]),
  );
  const start = performance.now();
  await client.listKeys();
  expect(performance.now() - start).toBeGreaterThanOrEqual(990);
  expect(calls.count).toBe(2);
  await stop?.();

  const later = serve(() => new Response(null, { status: 503, headers: { "Retry-After": "120" } }));
  expect(await failure(later.client.listKeys())).toMatchObject({ status: 503 });
  expect(later.calls.count).toBe(1);
});

test("each attempt has a timeout, also while the body arrives", async () => {
  const { client, calls } = serve(
    (n) => (n === 1 ? new Promise<never>(() => {}) : new Response(new ReadableStream())),
    { timeoutMs: 100 },
  );
  const error = await failure(client.listKeys());
  expect(error).toBeInstanceOf(NetworkError);
  expect(error).toMatchObject({ cause: { name: "TimeoutError" } });
  expect(calls.count).toBe(3);
});

test("a refused connection is a network error with its cause", async () => {
  const { client } = serve(() => new Response());
  await stop?.();
  const error = await failure(client.lookup(ruc));
  expect(error).toBeInstanceOf(NetworkError);
  expect(error).toMatchObject({ cause: expect.any(Error) });
});

test("an aborted signal ends the request and the retries", async () => {
  const { client, calls } = serve(() => new Response(null, { status: 503 }));
  const reason = new Error("The caller left");
  expect(await failure(client.listKeys(AbortSignal.abort(reason)))).toBe(reason);
  expect(calls.count).toBe(0);

  // The abort comes during the request, and then during the wait for a retry.
  const controllers = [new AbortController(), new AbortController()] as const;
  let sent = 0;
  const send = (async () => {
    const [first, second] = controllers;
    if (sent++ === 0) {
      first.abort(reason);
      throw first.signal.reason;
    }
    setTimeout(() => second.abort(reason), 10);
    return new Response(null, { status: 503 });
  }) as unknown as typeof fetch;
  const custom = new Client("top-secret", { fetch: send });
  for (const [i, controller] of controllers.entries()) {
    // oxlint-disable-next-line no-await-in-loop
    expect(await failure(custom.listKeys(controller.signal))).toBe(reason);
    expect(sent).toBe(i + 1);
  }
});

test("neither the client nor its errors show the API key", async () => {
  const { client } = serve(() => new Response(null, { status: 401 }));
  const error = await failure(client.listKeys());
  await stop?.();
  const network = await failure(client.startSync());
  for (const value of [client, error, network]) {
    expect(inspect(value, { depth: 10, showHidden: true })).not.toContain("top-secret");
    expect(JSON.stringify(value)).not.toContain("top-secret");
  }
});
