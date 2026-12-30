import { afterAll, test, expect } from "bun:test";

import { durationOf, periodOf } from "../src/features/syncs/period.ts";
import { startPlatform } from "./platform.ts";
const run = {
  status: "running",
  started_at: "2026-12-30T10:00:00Z",
  finished_at: null,
  rows_loaded: 0,
  rows_rejected: 0,
  error: null,
  progress: null,
};
const failed = { ...run, status: "failed", finished_at: "2026-12-30T10:01:00Z", error: "offline" };
let streams = 0;
let sent: unknown;
let query = "";
const { call, ids, cookies, stop } = await startPlatform(async (request) => {
  const url = new URL(request.url);
  if (url.pathname.endsWith("/events")) {
    const state = ++streams === 1 ? run : failed;
    return new Response("data: " + JSON.stringify(state) + "\n\n", {
      headers: { "Content-Type": "text/event-stream" },
    });
  }
  if (url.pathname.endsWith("/latest")) return Response.json(run);
  if (request.method === "POST") {
    sent = await request.json();
    return Response.json({ code: "sync_running", message: "Running" }, { status: 409 });
  }
  if (request.method === "PUT")
    return Response.json({ ...(await request.json()), next_run: run.started_at });
  query = url.search;
  return Response.json({
    items: [
      { ...failed, actor: { source: "member", identity: ids.write } },
      { ...failed, actor: { source: "member", identity: "removed" } },
    ],
    total: 22,
  });
});
afterAll(stop);
test("only writers can start and conflicts follow the existing run", async () => {
  expect((await call("syncs", "POST", { as: "read" })).status).toBe(403);
  const result = await call("syncs", "POST", { as: "write", body: { member: "spoof" } });
  expect(result.body.status).toBe("running");
  expect(sent).toEqual({ member: ids.write });
});
test("only writers can update the schedule", async () => {
  const body = { expression: "0 1 * * *", timezone: "UTC" };
  expect((await call("syncs/schedule", "PATCH", { as: "read", body })).status).toBe(403);
  expect((await call("syncs/schedule", "PATCH", { as: "write", body })).body).toMatchObject(body);
});
test("filter and pagination reach the API and former members stay anonymous", async () => {
  const result = await call("syncs", "GET", {
    as: "read",
    query: "?page=2&from=2026-12-30&to=2026-12-31",
  });
  expect(Object.fromEntries(new URLSearchParams(query))).toEqual({
    from: "2026-12-30",
    to: "2026-12-31",
    limit: "20",
    offset: "20",
  });
  expect(result.body.items[0].label).toBe("write@example.com");
  expect(result.body.items[1].label).toBeNull();
  expect(
    (await call("syncs", "GET", { as: "read", query: "?from=2026-12-31&to=2026-12-30" })).status,
  ).toBe(400);
});
test("a dropped upstream stream reconnects and returns the failure", async () => {
  const { GET } = await import("../src/app/api/syncs/events/route.ts");
  const response = await GET(
    new Request("http://localhost:3001/api/syncs/events", { headers: { cookie: cookies.read } }),
    { params: Promise.resolve({}) },
  );
  const text = await response.text();
  expect(streams).toBe(2);
  expect(text).toContain("running");
  expect(text).toContain("failed");
  expect(text).toContain("offline");
});

test("a link with wrong dates is not a filter", () => {
  expect(periodOf("2026-12-30", "2026-12-30")).toEqual({ from: "2026-12-30", to: "2026-12-30" });
  expect(periodOf("2026-02-30", "")).toEqual({ from: "", to: "" });
  expect(periodOf("2026-12-31", "2026-12-30")).toEqual({ from: "2026-12-31", to: "" });
});
test.each([
  ["2026-12-30T10:00:00.400Z", "0 s"],
  ["2026-12-30T10:05:12Z", "5 min 12 s"],
  ["2026-12-30T11:00:00Z", "1 h 0 min 0 s"],
])("the duration until %s is %s", (end, text) => {
  expect(durationOf(run.started_at, end)).toBe(text);
});
