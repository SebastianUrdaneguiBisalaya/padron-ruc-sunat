import { ClaudeAI } from "@ridemountainpig/svgl-react";
import { Wrench } from "lucide-react";

import { Reveal } from "@/shared/components/reveal";
import { Heading, Section } from "@/shared/components/section";
import type { SectionProps } from "@/shared/i18n";

import { content } from "./content";

export function Chat({ lang }: SectionProps) {
  const text = content[lang];
  return (
    <Section
      id="mcp"
      className="grid items-start gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
    >
      <div className="lg:sticky lg:top-28">
        <Heading>{text.title}</Heading>
        <p className="mt-6 max-w-[30em]">{text.summary}</p>
        <p className="mt-6 max-w-[34em] text-sm text-mute">{text.note}</p>
      </div>
      <div className="min-w-0 bg-white shadow-hairline">
        <div className="flex h-14 items-center justify-between gap-4 border-b border-line px-4 sm:px-8">
          <p className="flex items-center gap-3">
            <ClaudeAI aria-hidden="true" className="size-5 shrink-0" />
            {text.example}
          </p>
          <p className="font-mono text-[13px] text-mute max-sm:hidden">peru-ruc-lookup</p>
        </div>
        <Reveal effect="conversation" className="space-y-10 px-4 py-8 sm:px-8">
          {text.turns.map(({ question, call, answer }) => (
            <div key={call.tool} className="space-y-5">
              <p className="ml-auto w-fit max-w-[85%] rounded-2xl bg-ground px-4 py-2.5">
                <span className="sr-only">{text.person} </span>
                {question}
              </p>
              <div className="border border-line font-mono text-[13px]">
                <p className="flex items-center gap-2.5 border-b border-line px-4 py-2.5">
                  <Wrench aria-hidden="true" className="size-3.5 shrink-0 text-mute" />
                  {call.tool}
                </p>
                <dl className="grid gap-x-4 px-4 py-3 text-mute sm:grid-cols-[auto_1fr] sm:gap-y-1">
                  <dt className="font-sans">{text.request}</dt>
                  <dd className="wrap-anywhere text-ink max-sm:mb-2">{call.request}</dd>
                  <dt className="font-sans">{text.response}</dt>
                  <dd className="wrap-anywhere text-ink">{call.response}</dd>
                </dl>
              </div>
              <div className="flex gap-3">
                <ClaudeAI aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                <p>
                  <span className="sr-only">Claude: </span>
                  {answer}
                </p>
              </div>
            </div>
          ))}
        </Reveal>
      </div>
    </Section>
  );
}
