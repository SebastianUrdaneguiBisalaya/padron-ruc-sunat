import { ClaudeAI } from "@ridemountainpig/svgl-react";
import { Wrench } from "lucide-react";

import { Reveal } from "@/shared/components/reveal";
import { Heading, Section } from "@/shared/components/section";
import type { SectionProps } from "@/shared/i18n";

import { content } from "./content";

export function Chat({ lang }: SectionProps) {
  const text = content[lang];
  return (
    <Section id="mcp" className="grid items-start gap-10 lg:grid-cols-[2fr_3fr]">
      <div>
        <Heading>{text.title}</Heading>
        <p className="mt-6 max-w-sm text-mute">{text.note}</p>
      </div>
      <Reveal
        effect="conversation"
        className="min-w-0 space-y-7 bg-white p-4 shadow-hairline sm:p-9"
      >
        {text.turns.map(([question, call, answer]) => (
          <div key={call} className="space-y-3">
            <p className="ml-auto w-fit max-w-[90%] rounded-2xl bg-ground px-4 py-2">{question}</p>
            <code className="flex items-center gap-2 text-xs wrap-anywhere text-mute">
              <Wrench aria-hidden className="size-4 shrink-0" />
              {call}
            </code>
            <p className="flex gap-3 font-serif text-lg leading-snug">
              <ClaudeAI aria-hidden className="mt-1 size-5 shrink-0" />
              {answer}
            </p>
          </div>
        ))}
      </Reveal>
    </Section>
  );
}
