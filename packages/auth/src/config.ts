import { z } from "zod";

/** How a person signs in. Each email address uses only one. */
export type Method = "email" | "google";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const emails = z
  .string()
  .transform((list) =>
    list
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  )
  .pipe(z.array(z.email()).min(1));

const environment = z
  .object({
    WEB_URL: z.url({ protocol: /^https?$/ }).transform((url) => new URL(url)),
    WEB_AUTH_SECRET: z.string().min(32, "must have at least 32 characters"),
    WEB_ADMIN_EMAILS: emails,
    WEB_DATABASE_URL: z
      .string()
      .regex(/^file:.+/, "must be a local file, such as file:web.db")
      .transform((url) => url.slice("file:".length))
      .default("web.db"),
    WEB_RESEND_API_KEY: z.string().optional(),
    WEB_EMAIL_FROM: z.string().optional(),
    WEB_RESEND_TEMPLATE_ID: z.string().optional(),
    WEB_GOOGLE_CLIENT_ID: z.string().optional(),
    WEB_GOOGLE_CLIENT_SECRET: z.string().optional(),
  })
  .superRefine((env, context) => {
    const fail = (name: keyof typeof env, message: string) =>
      context.addIssue({ code: "custom", path: [name], message });

    // Cookies need HTTPS to be secret on a network.
    if (env.WEB_URL.protocol === "http:" && !LOCAL_HOSTS.has(env.WEB_URL.hostname)) {
      fail("WEB_URL", "must use https, except on this computer");
    }
    if (env.WEB_URL.pathname !== "/") fail("WEB_URL", "must not have a path");
    if (env.WEB_RESEND_API_KEY && !env.WEB_EMAIL_FROM) {
      fail("WEB_EMAIL_FROM", "is required with WEB_RESEND_API_KEY");
    }
    if (!env.WEB_RESEND_API_KEY && (env.WEB_EMAIL_FROM || env.WEB_RESEND_TEMPLATE_ID)) {
      fail("WEB_RESEND_API_KEY", "is required to send emails");
    }
    if (env.WEB_GOOGLE_CLIENT_ID && !env.WEB_GOOGLE_CLIENT_SECRET) {
      fail("WEB_GOOGLE_CLIENT_SECRET", "is required with WEB_GOOGLE_CLIENT_ID");
    }
    if (env.WEB_GOOGLE_CLIENT_SECRET && !env.WEB_GOOGLE_CLIENT_ID) {
      fail("WEB_GOOGLE_CLIENT_ID", "is required with WEB_GOOGLE_CLIENT_SECRET");
    }
    if (!env.WEB_RESEND_API_KEY && !env.WEB_GOOGLE_CLIENT_ID) {
      fail("WEB_RESEND_API_KEY", "or WEB_GOOGLE_CLIENT_ID is required: enable a sign-in method");
    }
  });

export interface AuthConfig {
  /** Public address, without a path. */
  origin: string;
  secret: string;
  /** Who enters without an invitation. */
  adminEmails: string[];
  /** Path of the SQLite file. */
  database: string;
  email?: { apiKey: string; from: string; templateId: string | undefined };
  google?: { clientId: string; clientSecret: string };
}

/** Reads the variables of the sign-in. The error names the wrong ones, without their values. */
export function readAuthConfig(variables: Record<string, string | undefined>): AuthConfig {
  // Docker Compose passes the variables without a value as empty.
  const filled = Object.fromEntries(Object.entries(variables).filter(([, value]) => value));
  const result = environment.safeParse(filled);
  if (!result.success) {
    const problems = result.error.issues.map(
      ({ code, message, path }) =>
        `  ${String(path[0])}: ${code === "invalid_type" ? "is required" : message}`,
    );
    throw new Error(`Invalid configuration:\n${problems.join("\n")}`);
  }
  const env = result.data;
  const config: AuthConfig = {
    origin: env.WEB_URL.origin,
    secret: env.WEB_AUTH_SECRET,
    adminEmails: env.WEB_ADMIN_EMAILS,
    database: env.WEB_DATABASE_URL,
  };
  if (env.WEB_RESEND_API_KEY && env.WEB_EMAIL_FROM) {
    config.email = {
      apiKey: env.WEB_RESEND_API_KEY,
      from: env.WEB_EMAIL_FROM,
      templateId: env.WEB_RESEND_TEMPLATE_ID,
    };
  }
  if (env.WEB_GOOGLE_CLIENT_ID && env.WEB_GOOGLE_CLIENT_SECRET) {
    config.google = {
      clientId: env.WEB_GOOGLE_CLIENT_ID,
      clientSecret: env.WEB_GOOGLE_CLIENT_SECRET,
    };
  }
  return config;
}
