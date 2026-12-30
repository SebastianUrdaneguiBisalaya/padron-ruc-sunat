import type { Lang } from "@peru-ruc-lookup/i18n";

export const BASE_PATH = "/api/auth";

/** Why a sign-in failed. `google_only` and `code_only` are only told to the owner of the address. */
export const signInErrors = [
  "invalid_code",
  "expired_code",
  "too_many_attempts",
  "too_many_requests",
  "google_only",
  "code_only",
  "no_access",
  "unknown",
] as const;

export type SignInErrorCode = (typeof signInErrors)[number];

export class SignInError extends Error {
  readonly code: SignInErrorCode;

  constructor(code: SignInErrorCode) {
    super(`Sign-in failed: ${code}`);
    this.name = "SignInError";
    this.code = code;
  }
}

/** Codes of Better Auth, in an answer or in the URL where Google returns. */
const known: Record<string, SignInErrorCode> = {
  INVALID_OTP: "invalid_code",
  OTP_EXPIRED: "expired_code",
  TOO_MANY_ATTEMPTS: "too_many_attempts",
  account_not_linked: "code_only",
  other_method: "google_only",
  no_access: "no_access",
  email_not_found: "no_access",
};

export function signInErrorCode(code: unknown): SignInErrorCode {
  return (typeof code === "string" && known[code]) || "unknown";
}

async function post(path: string, body: object): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${BASE_PATH}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new SignInError("unknown");
  }
  const answer: unknown = await response.json().catch(() => null);
  if (response.ok) return answer;
  if (response.status === 429) throw new SignInError("too_many_requests");
  throw new SignInError(signInErrorCode(field(answer, "code")));
}

function field(value: unknown, name: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, name) : undefined;
}

/** Asks for a code. The answer is the same whether the address has access or not. */
export async function requestCode(email: string): Promise<void> {
  await post("/email-otp/send-verification-otp", { email, type: "sign-in" });
}

export async function signInWithCode(email: string, code: string): Promise<void> {
  await post("/sign-in/email-otp", { email, otp: code });
}

/** Returns the address of Google where the sign-in continues. */
export async function startGoogle(lang: Lang): Promise<string> {
  const answer = await post("/sign-in/social", {
    provider: "google",
    callbackURL: `/?lang=${lang}`,
    errorCallbackURL: `/sign-in?lang=${lang}`,
    disableRedirect: true,
  });
  const url = field(answer, "url");
  if (typeof url !== "string") throw new SignInError("unknown");
  return url;
}

export async function signOut(): Promise<void> {
  await post("/sign-out", {});
}
