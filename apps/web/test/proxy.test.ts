import { expect, test } from "bun:test";
import { NextRequest } from "next/server";

import { proxy } from "../src/proxy.ts";

function visit(path: string, headers: Record<string, string> = {}) {
  const response = proxy(new NextRequest(`http://localhost:3001${path}`, { headers }));
  return {
    redirect: response.headers.get("location")?.replace("http://localhost:3001", ""),
    page: response.headers.get("x-middleware-rewrite")?.replace("http://localhost:3001", ""),
    cookie: response.cookies.get("lang")?.value,
  };
}

test("a URL without a language gets one and keeps its parameters", () => {
  const spanish = { "accept-language": "es-PE,es;q=0.9" };
  expect(visit("/").redirect).toBe("/?lang=en");
  expect(visit("/", spanish).redirect).toBe("/?lang=es");
  expect(visit("/", { ...spanish, cookie: "lang=en" }).redirect).toBe("/?lang=en");
  expect(visit("/", { ...spanish, cookie: "lang=fr" }).redirect).toBe("/?lang=es");
  expect(visit("/keys?page=2&lang=fr").redirect).toBe("/keys?page=2&lang=en");
});

test("a URL with a language shows its page and remembers it", () => {
  expect(visit("/keys?lang=es&page=2")).toEqual({
    redirect: undefined,
    page: "/es/keys?lang=es&page=2",
    cookie: "es",
  });
  expect(visit("/?lang=es", { cookie: "lang=es" }).cookie).toBeUndefined();
});

/** The nonce of a new page, after checking that Next.js receives it too. */
function visitNonce() {
  const { headers } = proxy(new NextRequest("http://localhost:3001/?lang=en"));
  const policy = headers.get("content-security-policy") ?? "";
  const nonce = /script-src 'self' 'nonce-([\w-]+)' 'strict-dynamic';/.exec(policy)?.[1];
  expect(policy).toContain("frame-ancestors 'none'");
  expect(headers.get("x-middleware-request-content-security-policy")).toBe(policy);
  expect(headers.get("x-middleware-request-x-nonce")).toBe(nonce ?? "");
  return nonce;
}

test("each page allows only its own scripts, with a nonce that never repeats", () => {
  const first = visitNonce();
  expect(first).toBeDefined();
  expect(visitNonce()).not.toBe(first);
});
