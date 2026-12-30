import { isLang, defaultLang } from "@peru-ruc-lookup/i18n";
import { betterAuth } from "better-auth";
import type { BetterAuthOptions } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { getMigrations } from "better-auth/db/migration";
import { emailOTP } from "better-auth/plugins/email-otp";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

import { BASE_PATH } from "./client.ts";
import type { AuthConfig, Method } from "./config.ts";
import { sendCode, sendInvitation } from "./email.ts";
import { roles } from "./roles.ts";
import type { Role } from "./roles.ts";
import { INVITATION_DAYS, createTeam } from "./team.ts";
import type { Team, TeamDependencies } from "./team.ts";

const MINUTE = 60;
const DAY = 24 * 60 * MINUTE;

const CODE_MINUTES = 10;
const CODE_ATTEMPTS = 3;
/** Codes that one email address can ask for in a window, whatever the IP address. */
const CODES_PER_EMAIL = 5;
const CODES_WINDOW = 15 * MINUTE;

const SEND_CODE = "/email-otp/send-verification-otp";
const CHECK_CODE = "/sign-in/email-otp";
const START_GOOGLE = "/sign-in/social";
const END_GOOGLE = "/callback/google";
const SIGN_OUT = "/sign-out";

export interface Member {
  id: string;
  email: string;
  /** Empty for people who sign in with a code. */
  name: string;
  role: Role;
}

export interface Auth {
  /** Where the platform is, without a path. */
  origin: string;
  team: Team;
  /** Sign-in methods that this deployment has enabled. */
  methods: Method[];
  /** Answers the requests under `/api/auth`. */
  handler: (request: Request) => Promise<Response>;
  /** The member behind a request, or null without a valid session. */
  member: (headers: Headers) => Promise<Member | null>;
  close: () => void;
}

/** Opens the accounts file, updates its tables and prepares the sign-in. */
export async function createAuth(
  config: AuthConfig,
  { revokeKeys }: Pick<TeamDependencies, "revokeKeys">,
): Promise<Auth> {
  const { email, google, adminEmails, secret } = config;
  const methods: Method[] = [];
  if (email) methods.push("email");
  if (google) methods.push("google");

  const db = new DatabaseSync(config.database);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");
  db.exec("CREATE TABLE IF NOT EXISTS code_request (email TEXT NOT NULL, at INTEGER NOT NULL)");
  db.exec("CREATE INDEX IF NOT EXISTS code_request_email ON code_request (email, at)");

  const digest = (purpose: string, value: string) =>
    createHmac("sha256", secret).update(`${purpose}:${value}`).digest("base64url");

  const team = createTeam(db, {
    adminEmails,
    revokeKeys,
    sendInvitation:
      email &&
      ((to, lang) => {
        const link = `${config.origin}/sign-in?lang=${lang}`;
        return sendInvitation(email, { to, link, days: INVITATION_DAYS, lang });
      }),
  });

  /** The role of someone who enters for the first time, or null if nobody has let them in. */
  const firstRole = (address: string): Role | null =>
    adminEmails.includes(address) ? "admin" : team.invitedRole(address);

  function hasAccess(address: string): boolean {
    const member = db.prepare('SELECT blocked FROM "user" WHERE email = ?').get(address);
    return member ? !member["blocked"] : firstRole(address) !== null;
  }

  /** Counts a request for a code. The addresses are of anyone, so only their digests are kept. */
  function countCodeRequest(address: string): boolean {
    const now = Math.floor(Date.now() / 1000);
    const key = digest("email", address);
    db.prepare("DELETE FROM code_request WHERE at <= ?").run(now - CODES_WINDOW);
    const row = db.prepare("SELECT count(*) AS total FROM code_request WHERE email = ?").get(key);
    if (Number(row?.["total"]) >= CODES_PER_EMAIL) return false;
    db.prepare("INSERT INTO code_request (email, at) VALUES (?, ?)").run(key, now);
    return true;
  }

  const options = {
    baseURL: config.origin,
    basePath: BASE_PATH,
    secret,
    database: db,
    telemetry: { enabled: false },
    onAPIError: { errorURL: "/sign-in" },
    session: { expiresIn: 7 * DAY, updateAge: DAY },
    advanced: {
      // Better Auth turns these checks off by itself in some environments.
      disableOriginCheck: false,
      disableCSRFCheck: false,
      useSecureCookies: config.origin.startsWith("https:"),
      // The answer does not wait for the email, or its time would tell who has access.
      backgroundTasks: {
        handler: (task) => {
          task.catch((error: unknown) => {
            console.error("The sign-in code was not sent:", error);
          });
        },
      },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: MINUTE,
      max: 60,
      customRules: {
        [SEND_CODE]: { window: MINUTE, max: 5 },
        [CHECK_CODE]: { window: MINUTE, max: 10 },
        [START_GOOGLE]: { window: MINUTE, max: 20 },
      },
    },
    user: {
      additionalFields: {
        role: { type: "string", required: true, input: false, defaultValue: "read" },
        method: { type: "string", required: true, input: false, defaultValue: "email" },
        blocked: { type: "boolean", required: true, input: false, defaultValue: false },
      },
      // Runs before an account is created, once the person has proved that the address is theirs.
      validateUserInfo: ({ user, source }) => {
        if (source.action !== "create-user") return;
        if (!user.email || !firstRole(user.email.toLowerCase())) return { error: "no_access" };
      },
    },
    account: {
      updateAccountOnSignIn: false,
      // An address keeps its method, unless the deployment no longer offers it.
      accountLinking: { enabled: !email, trustedProviders: ["google"] },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, context) => {
            const method = methodOf(context?.path);
            const role = firstRole(user.email);
            if (!role) throw noAccess();
            return {
              data: { ...user, method, role, ...(method === "email" && { name: "", image: null }) },
            };
          },
          after: async (user) => team.useInvitation(user.email),
        },
      },
      account: {
        create: {
          // Google only identifies the person: nothing uses its tokens afterwards.
          before: async (account) => ({
            data: { ...account, accessToken: null, refreshToken: null, idToken: null },
          }),
        },
      },
      session: {
        create: {
          before: async (session, context) => {
            const method = methodOf(context?.path);
            const row = db
              .prepare('SELECT method, blocked FROM "user" WHERE id = ?')
              .get(session.userId);
            if (!row || row["blocked"]) throw noAccess();
            const registered = row["method"];
            if (registered === method) return;
            if (methods.some((enabled) => enabled === registered)) {
              throw new APIError("FORBIDDEN", { code: "other_method", message: "Other method" });
            }
            db.prepare('UPDATE "user" SET method = ? WHERE id = ?').run(method, session.userId);
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (context) => {
        if (context.path !== SEND_CODE) return;
        const { email: address, type } = context.body;
        if (type !== "sign-in") throw new APIError("BAD_REQUEST");
        // The same limit for every address, so that it does not tell who has access.
        if (!countCodeRequest(address.toLowerCase())) throw new APIError("TOO_MANY_REQUESTS");
      }),
    },
    socialProviders: google
      ? {
          google: {
            ...google,
            prompt: "select_account",
            disableIdTokenSignIn: true,
            // Without an address that Google has verified, nobody enters.
            mapProfileToUser: (profile) => (profile.email_verified ? {} : { email: "" }),
          },
        }
      : {},
    plugins: email
      ? [
          emailOTP({
            otpLength: 6,
            expiresIn: CODE_MINUTES * MINUTE,
            allowedAttempts: CODE_ATTEMPTS,
            // Six digits are easy to guess from a plain digest, so it needs the secret.
            storeOTP: { hash: async (code) => digest("code", code) },
            sendVerificationOTP: async ({ email: to, otp: code }, context) => {
              if (!hasAccess(to)) return;
              const cookie = context?.getCookie("lang");
              const lang = isLang(cookie) ? cookie : defaultLang;
              await sendCode(email, { to, code, minutes: CODE_MINUTES, lang });
            },
          }),
        ]
      : [],
  } satisfies BetterAuthOptions;

  const { runMigrations } = await getMigrations(options);
  await runMigrations();
  const auth = betterAuth(options);

  // Better Auth has many more routes. Only the ones that the platform uses are open.
  const routes = new Set([`POST ${SIGN_OUT}`]);
  if (email) routes.add(`POST ${SEND_CODE}`).add(`POST ${CHECK_CODE}`);
  if (google) routes.add(`POST ${START_GOOGLE}`).add(`GET ${END_GOOGLE}`);

  return {
    origin: config.origin,
    team,
    methods,
    handler: async (request) => {
      const path = new URL(request.url).pathname.slice(BASE_PATH.length);
      if (!routes.has(`${request.method} ${path}`)) return new Response(null, { status: 404 });
      return auth.handler(request);
    },
    member: async (headers) => {
      const session = await auth.api.getSession({ headers });
      if (!session || session.user.blocked) return null;
      const { id, email: address, name } = session.user;
      const role = roles.find((known) => known === session.user.role);
      return role ? { id, email: address, name, role } : null;
    },
    close: () => db.close(),
  };
}

const noAccess = () =>
  new APIError("FORBIDDEN", { code: "no_access", message: "This account has no access" });

function methodOf(path: string | undefined): Method {
  if (path === CHECK_CODE) return "email";
  if (path?.startsWith("/callback/")) return "google";
  throw new APIError("FORBIDDEN");
}
