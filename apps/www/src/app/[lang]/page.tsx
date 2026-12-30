import { notFound } from "next/navigation";

import { Api } from "@/features/api/api";
import { Docker } from "@/features/docker/docker";
import { Footer } from "@/features/footer/footer";
import { Header } from "@/features/header/header";
import { Hero } from "@/features/hero/hero";
import { Inside } from "@/features/inside/inside";
import { Numbers } from "@/features/numbers/numbers";
import { Problem } from "@/features/problem/problem";
import { Sdks } from "@/features/sdks/sdks";
import { isLang } from "@/shared/i18n";
import { buildStructuredData } from "@/shared/seo";

export default async function HomePage({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();

  return (
    <>
      <script type="application/ld+json">{buildStructuredData(lang)}</script>
      <Header lang={lang} />
      <main>
        <Hero lang={lang} />
        <Problem lang={lang} />
        <Inside lang={lang} />
        <Docker lang={lang} />
        <Sdks lang={lang} />
        <Numbers lang={lang} />
        <Api lang={lang} />
      </main>
      <Footer lang={lang} />
    </>
  );
}
