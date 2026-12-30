import { LanguageSwitch } from "@/features/header/language-switch";
import type { SectionProps } from "@/shared/i18n";
import { logoPath } from "@/shared/logo";

import { content } from "./content";

export function Header({ lang }: SectionProps) {
  const text = content[lang];
  return (
    <div className="sticky top-4 z-10 h-0">
      <header className="mx-auto flex h-14 w-[calc(100%-32px)] max-w-[1120px] items-center justify-between gap-4 bg-white/80 pl-4 text-[15px] shadow-bar backdrop-blur-lg backdrop-saturate-150 sm:pl-5">
        <a href="#top" className="flex min-h-11 items-center gap-3 whitespace-nowrap">
          <svg
            aria-hidden="true"
            viewBox="0 0 4 4"
            shapeRendering="crispEdges"
            className="size-4 flex-none fill-ink"
          >
            <path d={logoPath} />
          </svg>
          <span className="max-[430px]:sr-only">Peru RUC Lookup</span>
        </a>
        <div className="flex h-full items-center gap-4 sm:gap-5 lg:gap-7">
          <nav aria-label={text.main} className="hidden gap-5 md:flex lg:gap-7">
            {text.sections.map(({ id, name }) => (
              <a key={id} href={`#${id}`} className="underline-offset-6 hover:underline">
                {name}
              </a>
            ))}
          </nav>
          <LanguageSwitch lang={lang} label={text.language} />
          <a
            href="#docker"
            className="flex h-full items-center bg-ink px-5 text-white transition-colors duration-200 hover:bg-[#3d3d3d]"
          >
            {text.deploy}
          </a>
        </div>
      </header>
    </div>
  );
}
