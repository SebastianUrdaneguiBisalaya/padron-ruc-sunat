import { Docker as DockerLogo } from "@ridemountainpig/svgl-react";

import { buttonStyles } from "@/shared/components/button-styles";
import { ExternalLink } from "@/shared/components/external-link";
import { PixelField } from "@/shared/components/pixel-field";
import { container } from "@/shared/components/section";
import type { SectionProps } from "@/shared/i18n";
import { links } from "@/shared/links";

import { content } from "./content";

export function Hero({ lang }: SectionProps) {
  const text = content[lang];
  return (
    <section id="top">
      <div
        className={`${container} flex flex-col items-center text-center pt-[clamp(128px,12vw,176px)]`}
      >
        <h1 className="max-w-[15em] text-[clamp(36px,4.5vw,62px)] leading-[1.05] font-medium tracking-[-0.035em] text-balance">
          {text.title}
        </h1>
        <p className="mt-6 max-w-[36em] text-balance">{text.summary}</p>
        <div className="mt-8 grid w-fit gap-3 sm:grid-cols-2">
          <a href="#docker" className={buttonStyles.solid}>
            <DockerLogo aria-hidden="true" className="h-5 w-auto" />
            {text.deploy}
          </a>
          <ExternalLink href={links.article} lang={lang} className={buttonStyles.outline}>
            {text.docs}
          </ExternalLink>
        </div>
      </div>
      <PixelField shape="field" className="mt-14 h-[440px]" />
    </section>
  );
}
