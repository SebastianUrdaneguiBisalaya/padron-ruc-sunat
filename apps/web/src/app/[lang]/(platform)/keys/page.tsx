import { can } from "@peru-ruc-lookup/auth/roles";
import { isLang } from "@peru-ruc-lookup/i18n";
import { keyTexts } from "@peru-ruc-lookup/i18n/web/keys";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Keys } from "@/features/keys/keys";
import { ownersOf } from "@/features/keys/server";
import { getAuth, requireMember } from "@/lib/auth";

type Props = PageProps<"/[lang]/keys">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  return isLang(lang) ? { title: keyTexts[lang].title } : {};
}

export default async function Page({ params }: Props) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  const member = await requireMember(lang, "platform:use");
  const owners = can(member.role, "keys:manage-all") ? ownersOf((await getAuth()).team) : null;
  return <Keys role={member.role} owners={owners} />;
}
