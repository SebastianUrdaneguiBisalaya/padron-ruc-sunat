import { isLang } from "@peru-ruc-lookup/i18n";
import { taxpayerTexts } from "@peru-ruc-lookup/i18n/web/taxpayers";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Taxpayers } from "@/features/taxpayers/taxpayers";
import { requireMember } from "@/lib/auth";

type Props = PageProps<"/[lang]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  return isLang(lang) ? { title: taxpayerTexts[lang].title } : {};
}

export default async function Page({ params }: Props) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  await requireMember(lang, "platform:use");
  return <Taxpayers />;
}
