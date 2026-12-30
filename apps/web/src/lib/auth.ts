import { createAuth, readAuthConfig } from "@peru-ruc-lookup/auth";
import type { Auth, Member } from "@peru-ruc-lookup/auth";
import { can } from "@peru-ruc-lookup/auth/roles";
import type { Permission } from "@peru-ruc-lookup/auth/roles";
import type { Lang } from "@peru-ruc-lookup/i18n";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import { revokeKeys } from "./api";

import "server-only";

// Next.js may load this file several times, and the team needs only one queue of changes.
const store: { auth?: Promise<Auth> } = ((globalThis as { platform?: object }).platform ??= {});

/** The sign-in of this deployment. It is opened on first use, because the build has no variables. */
export function getAuth(): Promise<Auth> {
  store.auth ??= createAuth(readAuthConfig(process.env), { revokeKeys });
  return store.auth;
}

/** The member who asks for the page, or null. It reads the session once per request. */
export const currentMember = cache(async (): Promise<Member | null> => {
  const requestHeaders = await headers();
  const { member } = await getAuth();
  return member(requestHeaders);
});

/** Every page except the sign-in calls it, because a layout does not run on every navigation. */
export async function requireMember(lang: Lang, permission: Permission): Promise<Member> {
  const member = (await currentMember()) ?? redirect(`/sign-in?lang=${lang}`);
  if (!can(member.role, permission)) notFound();
  return member;
}
