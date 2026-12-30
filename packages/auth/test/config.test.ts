import { expect, test } from "bun:test";

import { readAuthConfig } from "../src/config.ts";

const base = {
  WEB_URL: "https://ruc.example.com",
  WEB_AUTH_SECRET: "a-secret-of-at-least-32-characters",
  WEB_ADMIN_EMAILS: "Ana@Example.com, luis@example.com",
};
const email = { WEB_RESEND_API_KEY: "re_test", WEB_EMAIL_FROM: "RUC <ruc@example.com>" };
const google = { WEB_GOOGLE_CLIENT_ID: "id", WEB_GOOGLE_CLIENT_SECRET: "secret" };

test("each sign-in method is enabled by its variables", () => {
  const config = readAuthConfig({ ...base, ...email, WEB_GOOGLE_CLIENT_ID: "" });
  expect(config.adminEmails).toEqual(["ana@example.com", "luis@example.com"]);
  expect(config.email?.from).toBe("RUC <ruc@example.com>");
  expect(config.google).toBeUndefined();
  expect(readAuthConfig({ ...base, ...google }).email).toBeUndefined();
});

test.each([
  ["no method", base, "WEB_RESEND_API_KEY"],
  ["half of Google", { ...base, ...email, WEB_GOOGLE_CLIENT_ID: "id" }, "WEB_GOOGLE_CLIENT_SECRET"],
  ["no sender", { ...base, WEB_RESEND_API_KEY: "re_test" }, "WEB_EMAIL_FROM"],
  ["no administrator", { ...base, ...email, WEB_ADMIN_EMAILS: " , " }, "WEB_ADMIN_EMAILS"],
  ["plain http", { ...base, ...email, WEB_URL: "http://ruc.example.com" }, "WEB_URL"],
  ["a short secret", { ...base, ...email, WEB_AUTH_SECRET: "short-value" }, "WEB_AUTH_SECRET"],
])("refuses %s", (_, variables, name) => {
  expect(() => readAuthConfig(variables)).toThrow(name);
});

test("an error does not show the values", () => {
  let message = "";
  try {
    readAuthConfig({ ...base, ...email, WEB_AUTH_SECRET: "short-value" });
  } catch (error) {
    message = String(error);
  }
  expect(message).toContain("WEB_AUTH_SECRET");
  expect(message).not.toContain("short-value");
});
