"use client";

import { SignInError } from "@peru-ruc-lookup/auth/client";
import { errorTexts } from "@peru-ruc-lookup/i18n/web/errors";
import { signInTexts } from "@peru-ruc-lookup/i18n/web/sign-in";

import { useLang } from "@/providers/lang-provider";

/** Identifies an error, whatever its language. */
export function errorKey(error: Error): string {
  return error instanceof SignInError ? `sign-in:${error.code}` : "unknown";
}

/** The explanation of an error. Unknown ones never show their technical message. */
export function ErrorText({ error }: { error: Error }) {
  const lang = useLang();
  return error instanceof SignInError
    ? signInTexts[lang].errors[error.code]
    : errorTexts[lang].unknown;
}
