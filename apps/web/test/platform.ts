import type { Auth } from "@peru-ruc-lookup/auth";
import type { Role } from "@peru-ruc-lookup/auth/roles";
import { mock, spyOn } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Next.js provides it only while it builds.
mock.module("server-only", () => ({}));

const ORIGIN = "http://localhost:3001";
export const KEY = "an-owner-key-of-at-least-32-characters";

interface Call {
  as?: Role;
  params?: Record<string, string>;
  body?: unknown;
  query?: string;
  origin?: string;
  signal?: AbortSignal;
}

/** The platform with a member of each role, connected to a simulated API. */
export async function startPlatform(answer: (request: Request) => Response | Promise<Response>) {
  const folder = mkdtempSync(path.join(tmpdir(), "web-"));
  const api = Bun.serve({
    port: 0,
    fetch: (request) =>
      request.headers.get("authorization") === `Bearer ${KEY}`
        ? answer(request)
        : new Response(null, { status: 401 }),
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
  const auth: Auth = await getAuth();

  const post = (route: string, body: object) =>
    auth.handler(
      new Request(`${ORIGIN}/api/auth${route}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: ORIGIN },
        body: JSON.stringify(body),
      }),
    );

  const cookies = {} as Record<Role, string>;
  const ids = {} as Record<Role, string>;
  for (const role of ["read", "write", "admin"] as const) {
    const email = `${role}@example.com`;
    /* oxlint-disable no-await-in-loop -- each one needs its code */
    await auth.team.invite(email, role, "en");
    await post("/email-otp/send-verification-otp", { email, type: "sign-in" });
    const response = await post("/sign-in/email-otp", { email, otp: code });
    cookies[role] = response.headers.getSetCookie().join("; ");
    const member = await auth.member(new Headers({ Cookie: cookies[role] }));
    /* oxlint-enable no-await-in-loop */
    ids[role] = member?.id ?? "";
  }

  return {
    auth,
    cookies,
    ids,
    /** Calls the file of an internal route, such as `team/members`. */
    async call(file: string, method: string, options: Call = {}) {
      const { as, params = {}, body, query = "", origin = ORIGIN, signal } = options;
      const handlers = await import(`../src/app/api/${file}/route.ts`);
      const request = new Request(`${ORIGIN}/api/${file}${query}`, {
        method,
        headers: { ...(as && { Cookie: cookies[as] }), Origin: origin },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        ...(signal && { signal }),
      });
      const response: Response = await handlers[method](request, {
        params: Promise.resolve(params),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : undefined };
    },
    async stop() {
      auth.close();
      await api.stop(true);
      network.mockRestore();
      log.mockRestore();
      rmSync(folder, { recursive: true });
      for (const name of ["platform", "platformRoutes"]) Reflect.deleteProperty(globalThis, name);
    },
  };
}
