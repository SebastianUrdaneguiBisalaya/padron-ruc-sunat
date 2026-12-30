import { afterEach, beforeEach, expect, mock, setSystemTime, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { createAuth } from "../src/auth.ts";
import type { Auth } from "../src/auth.ts";
import type { AuthConfig } from "../src/config.ts";
import { TeamError, isTeamError } from "../src/team.ts";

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
const revokeKeys = mock(async (_id: string, _allowed: string[]) => {});
const network = spyOn(globalThis, "fetch");
const log = spyOn(console, "error");

async function start(config: Partial<AuthConfig> = { email, google }) {
  const settings = {
    origin: ORIGIN,
    secret: "a-secret-of-at-least-32-characters",
    adminEmails: [ADMIN],
    database: path.join(folder, "web.db"),
    ...config,
  };
  const created = await createAuth(settings, { revokeKeys });
  open.push(created);
  return created;
}

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

function jwt(claims: object) {
  return `${encode({ alg: "RS256", kid: "1" })}.${encode(claims)}.c2lnbmF0dXJl`;
}

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), "auth-"));
  revokeKeys.mockReset();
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

async function enterAs(address: string, role: "read" | "write" | "admin") {
  await auth.team.invite(address, role, "en");
  cookies.clear();
  await enterWithCode(address);
  const entered = await member();
  if (!entered) throw new Error(`${address} did not enter`);
  return entered;
}

const everyone = { limit: 10, offset: 0 };

test("an invited address enters with its role, and the invitation ends", async () => {
  await auth.team.invite("Eva@Example.com", "write", "es");
  expect(sent[0]).toMatchObject({
    to: [STRANGER],
    subject: "Ya puedes entrar a Consulta de RUC del Perú",
  });
  expect(sent[0]?.["text"]).toContain(`${ORIGIN}/sign-in?lang=es`);
  await enterWithCode(STRANGER);
  expect(await member()).toMatchObject({ email: STRANGER, role: "write" });
  expect(auth.team.invitations(everyone).total).toBe(0);
});

test("an invited address can enter with Google", async () => {
  await auth.team.invite(STRANGER, "read", "en");
  expect(await enterWithGoogle(STRANGER)).toBe("/?lang=es");
  expect(await member()).toMatchObject({ role: "read" });
});

test("an invitation does not work for another address", async () => {
  await auth.team.invite(STRANGER, "read", "en");
  expect(await enterWithGoogle("luis@example.com")).toContain("error=no_access");
  sent = [];
  await ask("luis@example.com");
  expect(sent).toEqual([]);
});

test("an expired or cancelled invitation does not work, also after asking for the code", async () => {
  await auth.team.invite(STRANGER, "read", "en");
  await ask(STRANGER);
  const code = lastCode();
  const [invitation] = auth.team.invitations(everyone).items;
  expect(invitation?.daysLeft).toBe(7);
  auth.team.cancelInvitation(invitation?.id ?? "");
  expect((await check(STRANGER, code)).body.code).toBe("no_access");

  await auth.team.invite(STRANGER, "read", "en");
  setSystemTime(Date.now() + 8 * 24 * 60 * 60_000);
  expect(auth.team.invitations(everyone).items[0]?.daysLeft).toBe(0);
  sent = [];
  await ask(STRANGER);
  expect(sent).toEqual([]);
  expect(await enterWithGoogle(STRANGER)).toContain("error=no_access");
});

test("an invitation is used once: a removed person does not enter again", async () => {
  const admin = await enterAs("luis@example.com", "admin");
  const eva = await enterAs(STRANGER, "write");
  await auth.team.remove(admin.id, eva.id);
  expect(revokeKeys.mock.calls).toEqual([[eva.id, []]]);
  expect(await member()).toBeNull();
  sent = [];
  await ask(STRANGER);
  expect(sent).toEqual([]);
  expect(await enterWithGoogle(STRANGER)).toContain("error=no_access");
});

test("a removed person loses the access even if the API does not revoke the keys", async () => {
  const admin = await enterAs("luis@example.com", "admin");
  const eva = await enterAs(STRANGER, "read");
  revokeKeys.mockRejectedValueOnce(new Error("offline"));
  await expect(auth.team.remove(admin.id, eva.id)).rejects.toThrow("keys_not_revoked");
  expect(await member()).toBeNull();
  await ask(STRANGER);
  expect(await enterWithGoogle(STRANGER)).toContain("error=");
  expect(await member()).toBeNull();
  const listed = auth.team.members(everyone).items.find(({ id }) => id === eva.id);
  expect(listed?.blocked).toBe(true);
  await auth.team.remove(admin.id, eva.id);
  expect(auth.team.members(everyone).items.map(({ id }) => id)).toEqual([admin.id]);
});

test("a new role works on the next request, and a lower one revokes the keys that it does not allow", async () => {
  const admin = await enterAs("luis@example.com", "admin");
  const eva = await enterAs(STRANGER, "read");
  await auth.team.setRole(admin.id, eva.id, "write");
  expect(revokeKeys).not.toHaveBeenCalled();
  expect((await member())?.role).toBe("write");
  await auth.team.setRole(admin.id, eva.id, "read");
  expect(revokeKeys.mock.calls).toEqual([[eva.id, ["read"]]]);
  expect((await member())?.role).toBe("read");
});

test("a role does not go down if the API does not revoke the keys", async () => {
  const admin = await enterAs("luis@example.com", "admin");
  const eva = await enterAs(STRANGER, "write");
  revokeKeys.mockRejectedValueOnce(new Error("offline"));
  await expect(auth.team.setRole(admin.id, eva.id, "read")).rejects.toThrow("keys_not_revoked");
  expect((await member())?.role).toBe("write");
});

test("there is always an administrator, even if two remove each other at the same time", async () => {
  const luis = await enterAs("luis@example.com", "admin");
  const eva = await enterAs(STRANGER, "admin");
  await expect(auth.team.remove(luis.id, luis.id)).rejects.toThrow("yourself");
  const results = await Promise.allSettled([
    auth.team.remove(luis.id, eva.id),
    auth.team.remove(eva.id, luis.id),
  ]);
  expect(results.map(({ status }) => status)).toEqual(["fulfilled", "rejected"]);
  await expect(auth.team.setRole("other", luis.id, "read")).rejects.toThrow("last_admin");
});

test("the administrators of the configuration do not change", async () => {
  await enterWithCode(ADMIN);
  const ana = await member();
  const luis = await enterAs("luis@example.com", "admin");
  await expect(auth.team.remove(luis.id, ana?.id ?? "")).rejects.toThrow("configured_admin");
  await expect(auth.team.setRole(luis.id, ana?.id ?? "", "read")).rejects.toThrow(
    "configured_admin",
  );
  await expect(auth.team.invite(ADMIN, "read", "en")).rejects.toThrow("already_member");
});

test("the people and the invitations have pages", async () => {
  for (const name of ["c", "a", "b"]) {
    // oxlint-disable-next-line no-await-in-loop -- one after another
    await auth.team.invite(`${name}@example.com`, "read", "en");
  }
  await auth.team.invite("A@example.com", "write", "en");
  const page = auth.team.invitations({ limit: 2, offset: 1 });
  expect(page.total).toBe(3);
  expect(page.items.map(({ email: address }) => address)).toEqual([
    "b@example.com",
    "c@example.com",
  ]);
  expect(auth.team.invitations({ limit: 1, offset: 0 }).items[0]?.role).toBe("write");
});

test("without emails, or if they fail, the invitation is valid", async () => {
  network.mockImplementation(
    Object.assign(async () => new Response(null, { status: 401 }), { preconnect: () => {} }),
  );
  await expect(auth.team.invite(STRANGER, "read", "en")).rejects.toThrow("email_not_sent");
  await Bun.sleep(5);
  auth = await start({ google });
  await auth.team.invite("luis@example.com", "read", "en");
  expect(auth.team.invitations(everyone).total).toBe(2);
});

test("an error of the team is recognised even if it comes from another copy of the code", () => {
  const copy = Object.assign(new Error("copy"), { name: "TeamError", code: "last_admin" });
  expect(isTeamError(copy)).toBe(true);
  expect(isTeamError(new TeamError("yourself"))).toBe(true);
  expect(isTeamError(Object.assign(new Error("other"), { code: "last_admin" }))).toBe(false);
});
