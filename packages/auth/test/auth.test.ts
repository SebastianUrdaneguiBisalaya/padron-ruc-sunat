import { afterEach, beforeEach, expect, setSystemTime, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { createAuth } from "../src/auth.ts";
import type { Auth } from "../src/auth.ts";
import type { AuthConfig } from "../src/config.ts";

const ORIGIN = "http://localhost:3001";
const ADMIN = "ana@example.com";
const STRANGER = "eva@example.com";

const email = { apiKey: "re_test", from: "ruc@example.com", templateId: undefined };
const google = { clientId: "client", clientSecret: "secret" };

let folder: string;
let auth: Auth;
let sent: Record<string, unknown>[];
let profile: Record<string, unknown>;
let cookies: Map<string, string>;
const open: Auth[] = [];
const network = spyOn(globalThis, "fetch");
const log = spyOn(console, "error");

async function start(config: Partial<AuthConfig> = { email, google }) {
  const created = await createAuth({
    origin: ORIGIN,
    secret: "a-secret-of-at-least-32-characters",
    adminEmails: [ADMIN],
    database: path.join(folder, "web.db"),
    ...config,
  });
  open.push(created);
  return created;
}

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

function jwt(claims: object) {
  return `${encode({ alg: "RS256", kid: "1" })}.${encode(claims)}.c2lnbmF0dXJl`;
}

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), "auth-"));
  sent = [];
  cookies = new Map();
  log.mockImplementation(() => {});
  const answer = async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith("https://api.resend.com/")) {
      sent.push(JSON.parse(String(init?.body)));
      return Response.json({ id: "1" });
    }
    if (url.startsWith("https://oauth2.googleapis.com/")) {
      return Response.json({ access_token: "token", token_type: "Bearer", id_token: jwt(profile) });
    }
    throw new Error(`Unexpected request to ${url}`);
  };
  network.mockImplementation(Object.assign(answer, { preconnect: () => {} }));
  auth = await start();
});

afterEach(() => {
  setSystemTime();
  for (const each of open.splice(0)) each.close();
  rmSync(folder, { recursive: true });
});

async function call(method: string, route: string, body?: object, headers = {}) {
  const response = await auth.handler(
    new Request(`${ORIGIN}/api/auth${route}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Origin: ORIGIN,
        "X-Forwarded-For": "203.0.113.7",
        Cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join("; "),
        ...headers,
      },
      ...(body && { body: JSON.stringify(body) }),
    }),
  );
  for (const cookie of response.headers.getSetCookie()) {
    const [, name = "", value = ""] = /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
    if (value) cookies.set(name, value);
    else cookies.delete(name);
  }
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text && JSON.parse(text) };
}

const ask = (address: string, headers = {}) =>
  call("POST", "/email-otp/send-verification-otp", { email: address, type: "sign-in" }, headers);

const check = (address: string, otp: string, headers = {}) =>
  call("POST", "/sign-in/email-otp", { email: address, otp }, headers);

const lastCode = () => /\b\d{6}\b/.exec(String(sent.at(-1)?.["text"]))?.[0] ?? "";

const wrong = (code: string) => (code === "000000" ? "111111" : "000000");

const member = () =>
  auth.member(new Headers({ Cookie: [...cookies].map((cookie) => cookie.join("=")).join("; ") }));

async function enterWithCode(address: string) {
  await ask(address);
  return check(address, lastCode());
}

async function enterWithGoogle(address: string, verified = true) {
  profile = { sub: address, email: address, email_verified: verified, name: "Ana" };
  const started = await call("POST", "/sign-in/social", {
    provider: "google",
    callbackURL: "/?lang=es",
    errorCallbackURL: "/sign-in?lang=es",
  });
  const url = new URL(started.body.url);
  profile["nonce"] = url.searchParams.get("nonce");
  const state = url.searchParams.get("state");
  const ended = await call("GET", `/callback/google?code=1&state=${state}`);
  return ended.headers.get("location") ?? "";
}

function query(sql: string) {
  const db = new DatabaseSync(path.join(folder, "web.db"));
  try {
    return db.prepare(sql).all();
  } finally {
    db.close();
  }
}

test("an administrator enters with a code and leaves", async () => {
  expect(await member()).toBeNull();
  expect((await enterWithCode("Ana@Example.com")).status).toBe(200);
  expect(await member()).toMatchObject({ email: ADMIN, role: "admin" });
  expect((await call("POST", "/sign-out", {})).status).toBe(200);
  expect(await member()).toBeNull();
});

test("the session cookie is not readable by scripts or sent from other sites", async () => {
  auth.close();
  open.splice(0);
  auth = await start({ email, origin: "https://ruc.example.com" });
  const request = (route: string, body: object) =>
    auth.handler(
      new Request(`https://ruc.example.com/api/auth${route}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://ruc.example.com" },
        body: JSON.stringify(body),
      }),
    );
  await request("/email-otp/send-verification-otp", { email: ADMIN, type: "sign-in" });
  const response = await request("/sign-in/email-otp", { email: ADMIN, otp: lastCode() });
  const cookie = response.headers.getSetCookie().find((each) => each.includes("session_token"));
  expect(cookie).toStartWith("__Secure-");
  expect(cookie).toMatch(/HttpOnly/i);
  expect(cookie).toMatch(/; Secure/i);
  expect(cookie).toMatch(/SameSite=Lax/i);
});

test("a stranger gets the same answers and no email", async () => {
  const owner = await ask(ADMIN);
  const stranger = await ask(STRANGER);
  expect([stranger.status, stranger.body]).toEqual([owner.status, owner.body]);
  expect(sent.map((message) => message["to"])).toEqual([[ADMIN]]);

  const code = wrong(lastCode());
  const ownerCheck = await check(ADMIN, code);
  const strangerCheck = await check(STRANGER, code);
  expect([strangerCheck.status, strangerCheck.body]).toEqual([ownerCheck.status, ownerCheck.body]);
  expect(query('SELECT * FROM "user"')).toEqual([]);
});

test("the answer does not wait for the email, and a failure tells nothing", async () => {
  network.mockImplementation(
    Object.assign(async () => new Response(null, { status: 401 }), { preconnect: () => {} }),
  );
  expect((await ask(ADMIN)).status).toBe(200);
  await Bun.sleep(5);
  expect(log.mock.lastCall?.join(" ")).toContain("Resend answered 401");
  expect(log.mock.lastCall?.join(" ")).not.toContain(ADMIN);
});

test("the email follows the language of the page", async () => {
  cookies.set("lang", "es");
  await ask(ADMIN);
  expect(sent[0]?.["subject"]).toBe("Tu código para iniciar sesión");
});

test("a deployment can use its own template of Resend", async () => {
  auth = await start({ email: { ...email, templateId: "template" } });
  await ask(ADMIN);
  expect(sent[0]).toMatchObject({
    template: { id: "template", variables: { MINUTES: 10, LANGUAGE: "en" } },
  });
  expect(sent[0]).not.toHaveProperty("html");
});

test("a code is stored as a digest and works once", async () => {
  await ask(ADMIN);
  const code = lastCode();
  expect(JSON.stringify(query("SELECT value FROM verification"))).not.toContain(code);
  expect((await check(ADMIN, code)).status).toBe(200);
  expect((await check(ADMIN, code)).body.code).toBe("INVALID_OTP");
});

test("a code expires", async () => {
  await ask(ADMIN);
  setSystemTime(Date.now() + 11 * 60_000);
  expect((await check(ADMIN, lastCode())).body.code).toBe("OTP_EXPIRED");
});

test("a code stops working after three wrong attempts", async () => {
  await ask(ADMIN);
  const code = lastCode();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    // oxlint-disable-next-line no-await-in-loop -- one after another
    expect((await check(ADMIN, wrong(code))).body.code).toBe("INVALID_OTP");
  }
  expect((await check(ADMIN, code)).body.code).toBe("TOO_MANY_ATTEMPTS");
  expect(await member()).toBeNull();
});

test("requests from one IP address are limited", async () => {
  const statuses: number[] = [];
  for (let index = 0; index < 11; index += 1) {
    // oxlint-disable-next-line no-await-in-loop -- one after another
    statuses.push((await check(`person${index}@example.com`, "000000")).status);
  }
  expect(statuses.slice(0, 10)).not.toContain(429);
  expect(statuses[10]).toBe(429);
});

test("codes for one email address are limited, from any IP address and with or without access", async () => {
  async function statuses(address: string) {
    const all: number[] = [];
    for (let index = 0; index < 6; index += 1) {
      const from = { "X-Forwarded-For": `198.51.100.${index}` };
      // oxlint-disable-next-line no-await-in-loop -- one after another
      all.push((await ask(address, from)).status);
    }
    return all;
  }
  const expected = [200, 200, 200, 200, 200, 429];
  expect(await statuses(ADMIN)).toEqual(expected);
  expect(await statuses(STRANGER)).toEqual(expected);
  expect(sent).toHaveLength(5);
  expect(JSON.stringify(query("SELECT * FROM code_request"))).not.toContain("example.com");
  setSystemTime(Date.now() + 16 * 60_000);
  expect((await ask(ADMIN)).status).toBe(200);
});

test("an administrator enters with Google, and its tokens are not stored", async () => {
  expect(await enterWithGoogle(ADMIN)).toBe("/?lang=es");
  expect(await member()).toMatchObject({ email: ADMIN, name: "Ana", role: "admin" });
  expect(query("SELECT accessToken, refreshToken, idToken FROM account")).toEqual([
    { accessToken: null, refreshToken: null, idToken: null },
  ]);
  cookies.clear();
  expect(await enterWithGoogle(ADMIN)).toBe("/?lang=es");
});

test("Google does not let in strangers or addresses that it has not verified", async () => {
  expect(await enterWithGoogle(STRANGER)).toContain("error=no_access");
  expect(await enterWithGoogle(ADMIN, false)).toContain("error=email_not_found");
  expect(await member()).toBeNull();
  expect(query('SELECT * FROM "user"')).toEqual([]);
});

test("an address registered with a code cannot enter with Google", async () => {
  await enterWithCode(ADMIN);
  cookies.clear();
  expect(await enterWithGoogle(ADMIN)).toContain("error=account_not_linked");
  expect(await member()).toBeNull();
});

test("an address registered with Google cannot enter with a code, and only its owner knows", async () => {
  await enterWithGoogle(ADMIN);
  cookies.clear();
  await ask(ADMIN);
  expect((await check(ADMIN, wrong(lastCode()))).body.code).toBe("INVALID_OTP");
  expect((await check(ADMIN, lastCode())).body.code).toBe("other_method");
  expect(await member()).toBeNull();
});

test("a method that is no longer enabled does not lock anyone out", async () => {
  await enterWithCode(ADMIN);
  cookies.clear();
  auth = await start({ google });
  expect(auth.methods).toEqual(["google"]);
  expect((await ask(ADMIN)).status).toBe(404);
  expect(await enterWithGoogle(ADMIN)).toBe("/?lang=es");
  cookies.clear();
  auth = await start({ email });
  expect((await enterWithCode(ADMIN)).status).toBe(200);
  expect(query('SELECT method FROM "user"')).toEqual([{ method: "email" }]);
});

test("other sites cannot use the routes", async () => {
  await enterWithCode(ADMIN);
  const evil = { Origin: "https://evil.example" };
  expect((await call("POST", "/sign-out", {}, evil)).status).toBe(403);
  expect((await ask(ADMIN, evil)).status).toBe(403);
  const outside = { provider: "google", callbackURL: "https://evil.example" };
  expect((await call("POST", "/sign-in/social", outside)).status).toBe(403);
  expect(await member()).not.toBeNull();
});

test("nobody chooses their role, and only the routes in use are open", async () => {
  await ask(ADMIN);
  const body = { email: ADMIN, otp: lastCode(), role: "read", method: "google", name: "x" };
  await call("POST", "/sign-in/email-otp", body);
  expect(query('SELECT role, method, name FROM "user"')).toEqual([
    { role: "admin", method: "email", name: "" },
  ]);
  expect((await call("POST", "/update-user", { name: "x" })).status).toBe(404);
  expect((await call("POST", "/sign-up/email", body)).status).toBe(404);
  expect((await call("GET", "/list-sessions")).status).toBe(404);
  const other = { email: ADMIN, type: "forget-password" };
  expect((await call("POST", "/email-otp/send-verification-otp", other)).status).toBe(400);
});

test("a session expires, and a changed cookie is not valid", async () => {
  await enterWithCode(ADMIN);
  const [name, value] = [...cookies].find(([key]) => key.includes("session_token")) ?? ["", ""];
  cookies.set(name, `x${value.slice(1)}`);
  expect(await member()).toBeNull();
  cookies.set(name, value);
  expect(await member()).not.toBeNull();
  setSystemTime(Date.now() + 8 * 24 * 60 * 60_000);
  expect(await member()).toBeNull();
});
