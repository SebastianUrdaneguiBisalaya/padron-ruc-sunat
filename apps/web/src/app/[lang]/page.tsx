import { isLang } from "@peru-ruc-lookup/i18n";
import { notFound } from "next/navigation";

import { Home } from "@/features/home/home";
import { LangSwitch } from "@/features/language/lang-switch";
import { ThemeSwitch } from "@/features/theme/theme-switch";

export default async function Page({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  return (
    <>
      <header className="fixed top-4 right-4 flex gap-1">
        <LangSwitch />
        <ThemeSwitch />
      </header>
      <Home lang={lang} />
    </>
  );
}
