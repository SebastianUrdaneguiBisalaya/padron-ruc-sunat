import { afterAll, beforeAll, expect, test } from "bun:test";

import { isTooLarge } from "../src/lib/body-limit.ts";
import { startPlatform } from "./platform.ts";

const post = (headers: Record<string, string>) =>
  new Request("http://localhost:3001/api/keys", { method: "POST", headers });

let platform: Awaited<ReturnType<typeof startPlatform>>;
beforeAll(async () => {
  platform = await startPlatform(() => Response.json({ results: [] }));
});
afterAll(() => platform.stop());

test("a body must say its size and be small", () => {
  expect(isTooLarge(post({ "content-length": "16384" }))).toBe(false);
  expect(isTooLarge(post({}))).toBe(false);
  expect(isTooLarge(post({ "content-length": "16385" }))).toBe(true);
  expect(isTooLarge(post({ "transfer-encoding": "chunked" }))).toBe(true);
});

test("the routes reject a large body before reading it, also without a session", async () => {
  const headers = {
    Origin: "http://localhost:3001",
    "Content-Type": "application/json",
    "Content-Length": "1000000",
  };
  const batch = await import("../src/app/api/taxpayers/batch/route.ts");
  const context = { params: Promise.resolve({}) };
  expect((await batch.POST(post(headers), context)).status).toBe(413);
  const auth = await import("../src/app/api/auth/[...all]/route.ts");
  expect((await auth.POST(post(headers))).status).toBe(413);
});
