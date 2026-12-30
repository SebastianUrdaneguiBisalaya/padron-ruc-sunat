import { can } from "@peru-ruc-lookup/auth/roles";
import { isLang } from "@peru-ruc-lookup/i18n";
import { syncTexts } from "@peru-ruc-lookup/i18n/web/syncs";
import { notFound } from "next/navigation";

import { Syncs } from "@/features/syncs/syncs";
import { requireMember } from "@/lib/auth";
type Props = PageProps<"/[lang]/syncs">;
export async function generateMetadata({ params }: Props) {
  const { lang } = await params;
  return isLang(lang) ? { title: syncTexts[lang].title } : {};
}
export default async function Page({ params }: Props) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  const member = await requireMember(lang, "platform:use");
  return (
    <Syncs start={can(member.role, "registry:sync")} edit={can(member.role, "registry:schedule")} />
  );
}
