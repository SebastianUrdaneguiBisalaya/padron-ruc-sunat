import { isLang, preferredLang } from "@peru-ruc-lookup/i18n";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const COOKIE = "lang";
const ONE_YEAR = 60 * 60 * 24 * 365;

/** Allows only the scripts of the platform. Next.js reads the nonce and adds it to its own. */
function contentSecurityPolicy(nonce: string): string {
  // React needs it for its messages while developing.
  const development = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development}`,
    // The components place themselves with inline styles.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
  ].join("; ");
}

/**
 * Keeps the language in the URL, as `?lang=es`. The pages are in `app/[lang]`, which is not visible
 * outside. A URL without a language gets the last one used or, the first time, the browser's.
 */
export function proxy(request: NextRequest) {
  const url = request.nextUrl.clone();
  const lang = url.searchParams.get("lang");
  const remembered = request.cookies.get(COOKIE)?.value;

  if (!isLang(lang)) {
    const chosen = isLang(remembered)
      ? remembered
      : preferredLang(request.headers.get("accept-language"));
    url.searchParams.set("lang", chosen);
    return NextResponse.redirect(url);
  }

  url.pathname = `/${lang}${url.pathname}`;
  const nonce = crypto.randomUUID();
  const policy = contentSecurityPolicy(nonce);
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);
  headers.set("X-Nonce", nonce);
  const response = NextResponse.rewrite(url, { request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  if (lang !== remembered) {
    response.cookies.set(COOKIE, lang, {
      httpOnly: true,
      maxAge: ONE_YEAR,
      path: "/",
      sameSite: "lax",
    });
  }
  return response;
}

export const config = {
  // Pages only: not the API routes, the files of Next.js or files with an extension.
  matcher: ["/((?!api/|_next/|.*\\.).*)"],
};
