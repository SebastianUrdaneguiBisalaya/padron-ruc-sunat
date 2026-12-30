import { signInErrorCode } from "@peru-ruc-lookup/auth/client";
import { isLang } from "@peru-ruc-lookup/i18n";
import { signInTexts } from "@peru-ruc-lookup/i18n/web/sign-in";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { LangSwitch } from "@/features/language/lang-switch";
import { PixelBackground } from "@/features/sign-in/pixel-background";
import { SignIn } from "@/features/sign-in/sign-in";
import { ThemeSwitch } from "@/features/theme/theme-switch";
import { currentMember, getAuth } from "@/lib/auth";

type Props = PageProps<"/[lang]/sign-in">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  return isLang(lang) ? { title: signInTexts[lang].title } : {};
}

export default async function Page({ params, searchParams }: Props) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  if (await currentMember()) redirect(`/?lang=${lang}`);
  const { error } = await searchParams;
  const { methods } = await getAuth();
  return (
    <div className="isolate grid min-h-dvh place-items-center px-4 py-18">
      <PixelBackground />
      <header className="absolute top-4 right-4 flex gap-1 bg-background">
        <LangSwitch />
        <ThemeSwitch />
      </header>
      <main className="w-full max-w-76">
        <SignIn methods={methods} googleError={error ? signInErrorCode(error) : null} />
      </main>
    </div>
  );
}
