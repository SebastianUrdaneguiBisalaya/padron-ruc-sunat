"use client";

import { notFoundTexts } from "@peru-ruc-lookup/i18n/web/not-found";
import { buttonVariants } from "@peru-ruc-lookup/ui/components/button";
import Link from "next/link";

import { Logo } from "@/components/logo";
import { useLang } from "@/providers/lang-provider";

/** What a page that does not exist shows, and one that the role of the member does not allow. */
export function NotFound() {
  const lang = useLang();
  const texts = notFoundTexts[lang];
  return (
    <div className="flex flex-col gap-6">
      <Logo className="size-7" />
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground tabular-nums">404</p>
        <h1 className="text-2xl font-semibold tracking-tight">{texts.title}</h1>
        <p className="text-sm text-muted-foreground">{texts.description}</p>
      </div>
      <Link href={`/?lang=${lang}`} className={buttonVariants({ size: "lg", className: "w-full" })}>
        {texts.home}
      </Link>
    </div>
  );
}
