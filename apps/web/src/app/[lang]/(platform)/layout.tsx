import { isLang } from "@peru-ruc-lookup/i18n";
import { notFound } from "next/navigation";

import { Shell } from "@/features/shell/shell";
import { requireMember } from "@/lib/auth";

export default async function Layout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  const member = await requireMember(lang, "platform:use");
  return (
    <Shell lang={lang} member={member}>
      {children}
    </Shell>
  );
}
