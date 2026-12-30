import { afterAll, beforeEach, expect, test } from "bun:test";

import { startPlatform } from "./platform.ts";

interface Key {
  id: string;
  owner: string | null;
  scope: string;
}

let keys: Key[] = [];
let offline = false;

/** The API, with only the operations of the keys. */
const { auth, cookies, ids, call, stop } = await startPlatform((request) => {
  if (offline) return new Response(null, { status: 400 });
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
});

beforeEach(() => {
  keys = [];
  offline = false;
});

afterAll(stop);

const operations: [string, string, NonNullable<Parameters<typeof call>[2]>, number][] = [
  ["team/members", "GET", {}, 200],
  ["team/members/[id]", "PATCH", { params: { id: "nobody" }, body: { role: "read" } }, 404],
  ["team/members/[id]", "DELETE", { params: { id: "nobody" } }, 404],
  ["team/invitations", "GET", {}, 200],
  [
    "team/invitations",
    "POST",
    { body: { email: "new@example.com", role: "read", lang: "es" } },
    204,
  ],
  ["team/invitations/[id]", "DELETE", { params: { id: "nobody" } }, 404],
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
  const answer = await call("team/members/[id]", "DELETE", {
    as: "admin",
    params: { id: ids.read },
    origin,
  });
  expect(answer).toEqual({ status: 403, body: { code: "foreign_origin" } });
});

test.each([
  { email: "not an email", role: "read", lang: "en" },
  { email: "new@example.com", role: "owner", lang: "en" },
  { email: "new@example.com", role: "read", lang: "fr" },
  null,
])("an invalid invitation is rejected: %p", async (body) => {
  expect((await call("team/invitations", "POST", { as: "admin", body })).status).toBe(400);
});

async function counts() {
  const { body } = await call("team/members", "GET", { as: "admin", query: "?page=1" });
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
  const change = { as: "admin", params: { id: ids.write } } as const;
  const lowered = await call("team/members/[id]", "PATCH", { ...change, body: { role: "read" } });
  expect(lowered.status).toBe(204);
  expect(keys.map(({ id }) => id)).toEqual([read, foreign, shared] as string[]);

  offline = true;
  expect(await call("team/members/[id]", "DELETE", change)).toEqual({
    status: 502,
    body: { code: "keys_not_revoked" },
  });
  expect(await auth.member(new Headers({ Cookie: cookies.write }))).toBeNull();
  offline = false;
  expect((await call("team/members/[id]", "DELETE", change)).status).toBe(204);
  expect(keys.map(({ id }) => id)).toEqual([foreign, shared] as string[]);
});
