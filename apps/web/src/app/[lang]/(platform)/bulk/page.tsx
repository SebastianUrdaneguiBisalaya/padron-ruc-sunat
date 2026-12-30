import { isLang } from "@peru-ruc-lookup/i18n";
import { bulkTexts } from "@peru-ruc-lookup/i18n/web/bulk";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Bulk } from "@/features/bulk/bulk";
import { requireMember } from "@/lib/auth";

type Props = PageProps<"/[lang]/bulk">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  return isLang(lang) ? { title: bulkTexts[lang].title } : {};
}

export default async function Page({ params }: Props) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  await requireMember(lang, "platform:use");
  return <Bulk />;
}
