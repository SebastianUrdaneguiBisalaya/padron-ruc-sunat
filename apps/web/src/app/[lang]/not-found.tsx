import { isLang } from "@peru-ruc-lookup/i18n";
import { notFoundTexts } from "@peru-ruc-lookup/i18n/web/not-found";
import type { Metadata } from "next";

import { PixelPage } from "@/components/pixel-page";
import { LangSwitch } from "@/features/language/lang-switch";
import { NotFound } from "@/features/not-found/not-found";
import { ThemeSwitch } from "@/features/theme/theme-switch";

/** The page exports it too: Next.js reads this one for the HTML, and that one in the browser. */
export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  return isLang(lang) ? { title: notFoundTexts[lang].title } : {};
}

export default function Page() {
  return (
    <PixelPage
      controls={
        <>
          <LangSwitch />
          <ThemeSwitch />
        </>
      }
    >
      <NotFound />
    </PixelPage>
  );
}
