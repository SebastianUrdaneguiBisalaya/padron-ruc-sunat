"use client";

import Link from "next/link";
import { useParams } from "next/navigation";

import { buttonStyles } from "@/shared/components/button-styles";
import { PixelField } from "@/shared/components/pixel-field";
import { container } from "@/shared/components/section";
import { defaultLang, isLang } from "@/shared/i18n";
import { logoPath } from "@/shared/logo";

import { content } from "./content";

/** The page of an address that does not exist. Next.js does not give it the language. */
export function NotFound() {
  const { lang: param } = useParams();
  const lang = isLang(param) ? param : defaultLang;
  const text = content[lang];
  return (
    <div className="flex min-h-dvh flex-col">
      <main
        className={`${container} flex w-full flex-1 flex-col items-center justify-center pt-20 pb-14 text-center`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 4 4"
          shapeRendering="crispEdges"
          className="size-8 fill-ink"
        >
          <path d={logoPath} />
        </svg>
        <p className="mt-8 font-mono text-mute">404</p>
        <h1 className="mt-3 max-w-[15em] text-[clamp(32px,4vw,54px)] leading-[1.05] font-medium tracking-[-0.035em] text-balance">
          {text.title}
        </h1>
        <p className="mt-6 max-w-[32em] text-balance">{text.summary}</p>
        <Link href={`/?lang=${lang}`} className={`${buttonStyles.solid} mt-8`}>
          {text.home}
        </Link>
      </main>
      <PixelField shape="edge" className="h-[38dvh]" />
    </div>
  );
}
