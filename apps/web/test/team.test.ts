import type { Auth } from "@peru-ruc-lookup/auth";
import type { Role } from "@peru-ruc-lookup/auth/roles";
import { afterAll, beforeAll, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Next.js provides it only while it builds.
mock.module("server-only", () => ({}));

const ORIGIN = "http://localhost:3001";
const KEY = "an-owner-key-of-at-least-32-characters";
const folder = mkdtempSync(path.join(tmpdir(), "team-"));

interface Key {
  id: string;
  owner: string | null;
  scope: string;
}

let keys: Key[] = [];
let offline = false;

/** The API, with only the operations of the keys. */
const api = Bun.serve({
  port: 0,
  fetch(request) {
    if (offline) return new Response(null, { status: 400 });
    if (request.headers.get("authorization") !== `Bearer ${KEY}`) {
      return new Response(null, { status: 401 });
    }
    const id = new URL(request.url).pathname.split("/")[3];
    if (request.method === "DELETE") {
      keys = keys.filter((key) => key.id !== id);
      return new Response(null, { status: 204 });
    }
    return Response.json(
      keys.map((key) =>
        Object.assign({ name: "key", requests_per_minute: null, expires_at: null }, key, {
          created_at: null,
          last_used_at: null,
          revoked_at: null,
        }),
      ),
    );
  },
});

let code = "";
const realFetch = globalThis.fetch;
const network = spyOn(globalThis, "fetch").mockImplementation(
  Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      if (!String(input).startsWith("https://api.resend.com/")) return realFetch(input, init);
      code = /\b\d{6}\b/.exec(String(init?.body))?.[0] ?? code;
      return Response.json({ id: "1" });
    },
    { preconnect: () => {} },
  ),
);
const log = spyOn(console, "error").mockImplementation(() => {});

let auth: Auth;
const cookies = {} as Record<Role, string>;
const ids = {} as Record<Role, string>;

const post = (route: string, body: object) =>
  auth.handler(
    new Request(`${ORIGIN}/api/auth${route}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN },
      body: JSON.stringify(body),
    }),
  );

async function signIn(email: string) {
  await post("/email-otp/send-verification-otp", { email, type: "sign-in" });
  const response = await post("/sign-in/email-otp", { email, otp: code });
  return response.headers.getSetCookie().join("; ");
}

beforeAll(async () => {
  Object.assign(process.env, {
    WEB_URL: ORIGIN,
    WEB_AUTH_SECRET: "a-secret-of-at-least-32-characters",
    WEB_ADMIN_EMAILS: "owner@example.com",
    WEB_DATABASE_URL: `file:${path.join(folder, "web.db")}`,
    WEB_RESEND_API_KEY: "re_test",
    WEB_EMAIL_FROM: "ruc@example.com",
    API_URL: `http://localhost:${api.port}`,
    API_ADMIN_KEY: KEY,
  });
  const { getAuth } = await import("../src/lib/auth.ts");
  auth = await getAuth();
  for (const role of ["read", "write", "admin"] as const) {
    // oxlint-disable-next-line no-await-in-loop -- each one needs its code
    await auth.team.invite(`${role}@example.com`, role, "en");
    // oxlint-disable-next-line no-await-in-loop -- each one needs its code
    cookies[role] = await signIn(`${role}@example.com`);
    // oxlint-disable-next-line no-await-in-loop -- each one needs its code
    const member = await auth.member(new Headers({ Cookie: cookies[role] }));
    ids[role] = member?.id ?? "";
  }
});

beforeEach(() => {
  keys = [];
  offline = false;
});

afterAll(async () => {
  auth.close();
  await api.stop(true);
  network.mockRestore();
  log.mockRestore();
  rmSync(folder, { recursive: true });
});

interface Call {
  as?: Role;
  id?: string;
  body?: unknown;
  query?: string;
  origin?: string;
}

async function call(file: string, method: string, options: Call = {}) {
  const { as, id = "", body, query = "", origin = ORIGIN } = options;
  const handlers = await import(`../src/app/api/team/${file}/route.ts`);
  const request = new Request(`${ORIGIN}/api/team${query}`, {
    method,
    headers: { ...(as && { Cookie: cookies[as] }), Origin: origin },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const response: Response = await handlers[method](request, { params: Promise.resolve({ id }) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined };
}

const operations: [string, string, Call, number][] = [
  ["members", "GET", {}, 200],
  ["members/[id]", "PATCH", { id: "nobody", body: { role: "read" } }, 404],
  ["members/[id]", "DELETE", { id: "nobody" }, 404],
  ["invitations", "GET", {}, 200],
  ["invitations", "POST", { body: { email: "new@example.com", role: "read", lang: "es" } }, 204],
  ["invitations/[id]", "DELETE", { id: "nobody" }, 404],
];

test.each(operations)("%s %s is only for administrators", async (file, method, options, status) => {
  expect(await call(file, method, options)).toEqual({
    status: 401,
    body: { code: "unauthorized" },
  });
  for (const as of ["read", "write"] as const) {
    // oxlint-disable-next-line no-await-in-loop -- one after another
    expect(await call(file, method, { ...options, as })).toEqual({
      status: 403,
      body: { code: "forbidden" },
    });
  }
  expect((await call(file, method, { ...options, as: "admin" })).status).toBe(status);
});

test("other sites cannot change the team with the session of an administrator", async () => {
  const origin = "https://evil.example";
  const answer = await call("members/[id]", "DELETE", { as: "admin", id: ids.read, origin });
  expect(answer).toEqual({ status: 403, body: { code: "foreign_origin" } });
});

test.each([
  { email: "not an email", role: "read", lang: "en" },
  { email: "new@example.com", role: "owner", lang: "en" },
  { email: "new@example.com", role: "read", lang: "fr" },
  null,
])("an invalid invitation is rejected: %p", async (body) => {
  expect((await call("invitations", "POST", { as: "admin", body })).status).toBe(400);
});

async function counts() {
  const { body } = await call("members", "GET", { as: "admin", query: "?page=1" });
  return Object.fromEntries(
    body.items.map((item: { email: string; keys: number | null }) => [item.email, item.keys]),
  );
}

test("the list counts the keys of each person, and works without the API", async () => {
  keys = [
    { id: "a".repeat(32), owner: ids.write, scope: "write" },
    { id: "b".repeat(32), owner: ids.write, scope: "read" },
    { id: "c".repeat(32), owner: null, scope: "read" },
  ];
  expect(await counts()).toEqual({
    "admin@example.com": 0,
    "read@example.com": 0,
    "write@example.com": 2,
  });
  offline = true;
  expect((await counts())["write@example.com"]).toBeNull();
});

test("a lower role revokes only the keys that it does not allow, and a removal all of them", async () => {
  const [write, read, foreign, shared] = ["a", "b", "c", "d"].map((letter) => letter.repeat(32));
  keys = [
    { id: write ?? "", owner: ids.write, scope: "write" },
    { id: read ?? "", owner: ids.write, scope: "read" },
    { id: foreign ?? "", owner: ids.read, scope: "read" },
    { id: shared ?? "", owner: null, scope: "write" },
  ];
  const change = { as: "admin", id: ids.write } as const;
  const lowered = await call("members/[id]", "PATCH", { ...change, body: { role: "read" } });
  expect(lowered.status).toBe(204);
  expect(keys.map(({ id }) => id)).toEqual([read, foreign, shared] as string[]);

  offline = true;
  expect(await call("members/[id]", "DELETE", change)).toEqual({
    status: 502,
    body: { code: "keys_not_revoked" },
  });
  expect(await auth.member(new Headers({ Cookie: cookies.write }))).toBeNull();
  offline = false;
  expect((await call("members/[id]", "DELETE", change)).status).toBe(204);
  expect(keys.map(({ id }) => id)).toEqual([foreign, shared] as string[]);
});
