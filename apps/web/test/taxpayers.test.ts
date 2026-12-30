import { afterAll, beforeEach, expect, test } from "bun:test";

import { createRateLimit } from "../src/lib/rate-limit.ts";
import { startPlatform } from "./platform.ts";

const taxpayer = {
  ruc: "20999900011",
  name: "COMERCIAL EJEMPLO S.A.C.",
  status: "ACTIVO",
  condition: "HABIDO",
  ubigeo: "150122",
  street_type: null,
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

let asked: string[] = [];
let answer: () => Response = () => Response.json({ items: [taxpayer], count: 1, total: 41 });

const { call, stop } = await startPlatform((request) => {
  const { pathname, search } = new URL(request.url);
  asked.push(pathname + search);
  return answer();
});

const problem = (status: number, code: string) => () =>
  Response.json({ code, message: "Explanation" }, { status });

beforeEach(() => {
  asked = [];
  answer = () => Response.json({ items: [taxpayer], count: 1, total: 41 });
});

afterAll(stop);

test.each(["taxpayers", "taxpayers/[ruc]", "registry"])("%s needs a session", async (file) => {
  expect((await call(file, "GET")).status).toBe(401);
  expect(asked).toEqual([]);
});

test("a page and a search reach the API", async () => {
  const { status, body } = await call("taxpayers", "GET", {
    as: "read",
    query: "?search=%20ejemplo%20%26%20hijos&page=3",
  });
  expect(status).toBe(200);
  expect(body.total).toBe(41);
  expect(body.items[0]).toMatchObject({ ruc: taxpayer.ruc, streetType: null });
  const { searchParams } = new URL(asked[0] ?? "", "http://api");
  expect(Object.fromEntries(searchParams)).toEqual({
    limit: "20",
    offset: "40",
    search: "ejemplo & hijos",
  });
});

test("eleven digits are looked up as a RUC, and a missing one is an empty list", async () => {
  const query = `?search=${taxpayer.ruc}`;
  answer = () => Response.json(taxpayer);
  const found = await call("taxpayers", "GET", { as: "read", query });
  expect(found.body).toMatchObject({ total: 1, items: [{ ruc: taxpayer.ruc }] });
  expect(asked).toEqual([`/v1/ruc/${taxpayer.ruc}`]);

  answer = problem(404, "ruc_not_found");
  const missing = await call("taxpayers", "GET", { as: "read", query });
  expect(missing).toEqual({ status: 200, body: { total: 0, items: [] } });
});

test.each([
  [problem(400, "invalid_query"), 400, "invalid_search"],
  [problem(404, "ruc_not_found"), 404, "ruc_not_found"],
  [problem(401, "unauthorized"), 502, "api_unavailable"],
  [() => new Response("<html>", { status: 404 }), 502, "api_unavailable"],
])("a problem of the API has its own code: %#", async (failure, status, code) => {
  answer = failure;
  const params = { ruc: taxpayer.ruc };
  expect(await call("taxpayers/[ruc]", "GET", { as: "read", params })).toEqual({
    status,
    body: { code },
  });
});

test("a registry that is not loaded and an API that fails are different problems", async () => {
  answer = problem(503, "no_data");
  expect((await call("taxpayers", "GET", { as: "read" })).body).toEqual({ code: "no_data" });
  answer = problem(500, "internal_error");
  expect((await call("taxpayers", "GET", { as: "read" })).body).toEqual({
    code: "api_unavailable",
  });
});

test("a malformed RUC never reaches the API", async () => {
  const params = { ruc: "../keys" };
  expect(await call("taxpayers/[ruc]", "GET", { as: "read", params })).toEqual({
    status: 400,
    body: { code: "invalid_ruc" },
  });
  expect(asked).toEqual([]);
});

test("the registry tells its last sync, or that there is none", async () => {
  const sync = { status: "succeeded", finished_at: "2026-12-29T11:03:00Z" };
  answer = () =>
    Response.json({
      ...sync,
      started_at: "2026-12-29T11:00:00Z",
      rows_loaded: 1,
      rows_rejected: 0,
      error: null,
      progress: null,
    });
  expect((await call("registry", "GET", { as: "read" })).body).toEqual({
    sync: { status: "succeeded", finishedAt: "2026-12-29T11:03:00.000Z" },
  });
  answer = problem(404, "sync_not_found");
  expect((await call("registry", "GET", { as: "read" })).body).toEqual({ sync: null });
});

test("a member who asks too much waits, and the others do not", async () => {
  const statuses = await Promise.all(
    Array.from({ length: 80 }, async () => (await call("registry", "GET", { as: "write" })).status),
  );
  expect(statuses).toContain(429);
  expect((await call("taxpayers", "GET", { as: "admin" })).status).toBe(200);
});

test("the limit recovers with time and never saves more than the burst", () => {
  let time = 0;
  const limit = createRateLimit(2, 0.5, () => time);
  expect([limit("ana"), limit("ana"), limit("ana"), limit("luis")]).toEqual([0, 0, 2, 0]);
  time = 2000;
  expect([limit("ana"), limit("ana")]).toEqual([0, 2]);
  time = 1_000_000;
  expect([limit("ana"), limit("ana"), limit("ana")]).toEqual([0, 0, 2]);
});
