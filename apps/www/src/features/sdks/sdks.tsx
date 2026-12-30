import { GoLight, Python, TypeScript } from "@ridemountainpig/svgl-react";
import type { ReactNode } from "react";

import { Code } from "@/shared/components/code";
import { CopyButton } from "@/shared/components/copy-button";
import { Heading, Section } from "@/shared/components/section";
import type { SectionProps } from "@/shared/i18n";

import { content } from "./content";
import { examples } from "./examples";
import type { SdkId } from "./examples";

const logos: Record<SdkId, ReactNode> = {
  typescript: <TypeScript aria-hidden="true" className="size-6" />,
  python: <Python aria-hidden="true" className="size-7" />,
  // SVGL names the variants after the background: this one is black.
  go: <GoLight aria-hidden="true" className="h-5 w-auto" />,
};

export function Sdks({ lang }: SectionProps) {
  const text = content[lang];
  return (
    <Section id="sdks">
      <Heading>{text.title}</Heading>
      <p className="mt-6 max-w-[36em]">{text.summary}</p>
      <div className="mt-16 grid gap-x-5 gap-y-14 lg:grid-cols-3">
        {examples.map(({ id, name, install, code }) => (
          <article key={id} className="flex min-w-0 flex-col">
            <div className="flex h-8 items-center gap-3">
              {logos[id]}
              <h3 className="text-lg font-semibold">{name}</h3>
            </div>
            <p className="mt-2 mb-5">{text.requirements[id]}</p>
            <div className="flex flex-1 flex-col bg-white shadow-hairline">
              <div className="flex h-14 items-center border-b border-line pl-[18px]">
                <Code
                  code={install}
                  syntax="shellscript"
                  label={`${text.install}: ${name}`}
                  className="min-w-0 flex-1 text-[12.5px] [scrollbar-width:none]"
                />
                <CopyButton
                  text={install}
                  labels={text.copy}
                  iconOnly
                  className="relative flex h-full w-[52px] flex-none cursor-pointer items-center justify-center text-mute transition-colors hover:text-ink"
                />
              </div>
              <Code
                code={code}
                syntax={id}
                label={`${text.example}: ${name}`}
                className="flex-1 px-[18px] py-5 text-[12.5px]"
              />
            </div>
          </article>
        ))}
      </div>
    </Section>
  );
}
