import { Reveal } from "@/shared/components/reveal";
import { Heading, Section } from "@/shared/components/section";
import { Squares } from "@/shared/components/squares";
import type { SectionProps } from "@/shared/i18n";

import { content } from "./content";
import { files, secondColors, stages } from "./measurements";

export function Numbers({ lang }: SectionProps) {
  const text = content[lang];
  const summary = stages.map(({ id, seconds }) => `${text.stages[id]} ${seconds.toFixed(1)}`);
  return (
    <Section id="numbers">
      <Heading>{text.title}</Heading>
      <div role="img" aria-label={`${text.chart}: ${summary.join(", ")}.`} className="mt-16">
        <Reveal
          effect="count"
          className="[&>span:last-child]:[clip-path:inset(0_50%_0_0)] grid grid-cols-[repeat(auto-fill,minmax(20px,1fr))] gap-[3px] sm:grid-cols-[repeat(auto-fill,minmax(30px,1fr))]"
        >
          <Squares colors={secondColors()} />
        </Reveal>
      </div>
      <dl className="mt-7 grid grid-cols-2 gap-5 tabular-nums md:grid-cols-4">
        {stages.map(({ id, seconds, color }) => (
          <div key={id} className="relative pl-7">
            <dt>
              <span aria-hidden="true" className={`absolute top-1 left-0 size-4 ${color}`} />
              {text.stages[id]}
            </dt>
            <dd className="text-[22px] leading-[1.2]">{seconds.toFixed(1)} s</dd>
          </div>
        ))}
      </dl>
      <div className="mt-26 grid grid-cols-2 items-end gap-5 md:grid-cols-3">
        <div className="col-span-full self-start md:col-span-1">
          <h3 className="mb-2.5 text-lg leading-tight font-semibold">{text.disk.title}</h3>
          <p className="max-w-[22em]">{text.disk.description}</p>
        </div>
        {files.map(({ id, size, squares, color }) => (
          <div key={id} className="self-end">
            <div
              aria-hidden="true"
              className="grid grid-cols-[repeat(16,minmax(0,1fr))] gap-px md:gap-0.5"
            >
              <Squares colors={Array.from({ length: squares }, () => color)} />
            </div>
            {/* Two lines on phones, so that both charts share their base. */}
            <p className="mt-3.5 min-h-[4.5em] max-md:text-sm md:min-h-0">
              {size}
              <br />
              {text.files[id]}
            </p>
          </div>
        ))}
      </div>
      <p className="mt-14 max-w-[44em] text-sm text-mute">{text.method}</p>
    </Section>
  );
}
