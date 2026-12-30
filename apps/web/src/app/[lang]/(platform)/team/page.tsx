import { isLang } from "@peru-ruc-lookup/i18n";
import { teamTexts } from "@peru-ruc-lookup/i18n/web/team";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Team } from "@/features/team/team";
import { getAuth, requireMember } from "@/lib/auth";

type Props = PageProps<"/[lang]/team">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  return isLang(lang) ? { title: teamTexts[lang].title } : {};
}

export default async function Page({ params }: Props) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  const { id } = await requireMember(lang, "team:manage");
  const { methods } = await getAuth();
  return <Team memberId={id} byEmail={methods.includes("email")} />;
}
