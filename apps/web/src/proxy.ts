import { isLang, preferredLang } from "@peru-ruc-lookup/i18n";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const COOKIE = "lang";
const ONE_YEAR = 60 * 60 * 24 * 365;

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
  const response = NextResponse.rewrite(url);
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
