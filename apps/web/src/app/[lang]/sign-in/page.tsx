import { isLang } from "@peru-ruc-lookup/i18n";
import { signInTexts } from "@peru-ruc-lookup/i18n/web/sign-in";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { PixelPage } from "@/components/pixel-page";
import { LangSwitch } from "@/features/language/lang-switch";
import { SignIn } from "@/features/sign-in/sign-in";
import { ThemeSwitch } from "@/features/theme/theme-switch";
import { currentMember, getAuth } from "@/lib/auth";

type Props = PageProps<"/[lang]/sign-in">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  return isLang(lang) ? { title: signInTexts[lang].title } : {};
}

export default async function Page({ params }: Props) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  if (await currentMember()) redirect(`/?lang=${lang}`);
  const { methods } = await getAuth();
  return (
    <PixelPage
      controls={
        <>
          <LangSwitch />
          <ThemeSwitch />
        </>
      }
    >
      <SignIn methods={methods} />
    </PixelPage>
  );
}
