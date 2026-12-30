import { createAuth, readAuthConfig } from "@peru-ruc-lookup/auth";
import type { Auth, Member } from "@peru-ruc-lookup/auth";
import type { Lang } from "@peru-ruc-lookup/i18n";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import "server-only";

let auth: Promise<Auth> | undefined;

/** The sign-in of this deployment. It is opened on first use, because the build has no variables. */
export function getAuth(): Promise<Auth> {
  auth ??= createAuth(readAuthConfig(process.env));
  return auth;
}

/** The member who asks for the page, or null. It reads the session once per request. */
export const currentMember = cache(async (): Promise<Member | null> => {
  const requestHeaders = await headers();
  const { member } = await getAuth();
  return member(requestHeaders);
});

/** Every page except the sign-in calls it, because a layout does not run on every navigation. */
export async function requireMember(lang: Lang): Promise<Member> {
  return (await currentMember()) ?? redirect(`/sign-in?lang=${lang}`);
}
