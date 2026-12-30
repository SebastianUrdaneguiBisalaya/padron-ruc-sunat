import { Docker as DockerLogo } from "@ridemountainpig/svgl-react";

import { buttonStyles } from "@/shared/components/button-styles";
import { ExternalLink } from "@/shared/components/external-link";
import { PixelField } from "@/shared/components/pixel-field";
import { container, headingStyles } from "@/shared/components/section";
import type { SectionProps } from "@/shared/i18n";
import { links } from "@/shared/links";

import { content } from "./content";

export function Footer({ lang }: SectionProps) {
  const text = content[lang];
  return (
    <footer>
      <PixelField shape="edge" className="h-60" />
      <div className="bg-ink text-ground">
        <div className={`${container} pt-14 pb-12`}>
          <div className="flex flex-wrap justify-between gap-14">
            <div className="flex-[999_1_420px] max-sm:basis-full">
              <p className={`${headingStyles} mb-7 max-w-[9em]`}>{text.title}</p>
              <div className="grid w-fit gap-3">
                <a href="#docker" className={buttonStyles.inverted}>
                  <DockerLogo aria-hidden="true" className="h-5 w-auto" />
                  {text.deploy}
                </a>
                <ExternalLink
                  href={links.article}
                  lang={lang}
                  className={buttonStyles.invertedOutline}
                >
                  {text.docs}
                </ExternalLink>
              </div>
            </div>
            {text.groups.map((group) => (
              <nav key={group.title} aria-label={group.title} className="flex-[0_1_160px]">
                <p className="text-[15px] text-[#b8b8b8]">{group.title}</p>
                <ul className="mt-1">
                  {group.links.map(({ name, href }) => (
                    <li key={href}>
                      <ExternalLink
                        href={href}
                        lang={lang}
                        className="block py-1.5 text-[15px] underline-offset-6 hover:underline"
                      >
                        {name}
                      </ExternalLink>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
          <p className="mt-20 text-sm text-[#b8b8b8]">{text.legal}</p>
        </div>
      </div>
    </footer>
  );
}
