import { isLang } from "@peru-ruc-lookup/i18n";
import { notFound } from "next/navigation";

import { Home } from "@/features/home/home";
import { requireMember } from "@/lib/auth";

export default async function Page({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  await requireMember(lang, "platform:use");
  return <Home lang={lang} />;
}
