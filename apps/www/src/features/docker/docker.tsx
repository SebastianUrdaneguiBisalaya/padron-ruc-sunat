import { Docker as DockerLogo } from "@ridemountainpig/svgl-react";

import { buttonStyles } from "@/shared/components/button-styles";
import { Code } from "@/shared/components/code";
import { CopyButton } from "@/shared/components/copy-button";
import { Heading, Section } from "@/shared/components/section";
import type { SectionProps } from "@/shared/i18n";

import { content } from "./content";

export function Docker({ lang }: SectionProps) {
  const text = content[lang];
  return (
    <Section id="docker" className="flex flex-wrap gap-x-16 gap-y-12">
      <div className="min-w-0 flex-[1_1_320px]">
        <DockerLogo aria-hidden="true" className="mb-5 h-10 w-auto" />
        <Heading>{text.title}</Heading>
        <p className="mt-6 max-w-[22em]">{text.requirements}</p>
        <CopyButton
          text={text.commands}
          labels={text.copy}
          className={`${buttonStyles.solid} mt-7 min-w-56`}
        />
      </div>
      <div className="min-w-0 flex-[999_1_600px] bg-white shadow-hairline max-sm:basis-full">
        <Code
          code={text.commands}
          syntax="shellscript"
          label={text.commandsLabel}
          className="px-[clamp(18px,3vw,36px)] py-7 text-[12.5px] sm:text-[13px]"
        />
      </div>
    </Section>
  );
}
