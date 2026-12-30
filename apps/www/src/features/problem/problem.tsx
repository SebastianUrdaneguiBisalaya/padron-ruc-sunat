import type { ReactNode } from "react";

import { Reveal } from "@/shared/components/reveal";
import { Heading, Section } from "@/shared/components/section";
import { Squares } from "@/shared/components/squares";
import type { SectionProps } from "@/shared/i18n";

import { content } from "./content";

const LANE = "grid grid-cols-[repeat(56,minmax(0,1fr))] gap-px md:gap-[3px]";
const COLUMNS = 56;
const ROWS = 3;

// The block takes 3 columns of each row, after the first 18.
const BLOCKED = Array.from({ length: (COLUMNS - 3) * ROWS }, (_, index) =>
  index % (COLUMNS - 3) < 18 ? "bg-step-2" : "bg-[#e8e8e8]",
);
const COMPLETE = Array.from({ length: COLUMNS * ROWS }, () => "bg-step-4");

interface LaneProps {
  title: string;
  description: string;
  children: ReactNode;
}

function Lane({ title, description, children }: LaneProps) {
  return (
    <div>
      <div aria-hidden="true">{children}</div>
      <div className="mt-5 flex flex-wrap gap-x-12 gap-y-1.5">
        <h3 className="flex-[1_1_300px] text-lg font-semibold">{title}</h3>
        <p className="max-w-[38em] flex-[2_1_480px]">{description}</p>
      </div>
    </div>
  );
}

export function Problem({ lang }: SectionProps) {
  const text = content[lang];
  return (
    <Section id="problem">
      <Heading>{text.title}</Heading>
      <div className="mt-18 flex flex-col gap-14">
        <Lane {...text.page}>
          <div className={LANE}>
            <span className="[grid-area:1/19/4/22] bg-ink" />
            <Squares colors={BLOCKED} />
          </div>
        </Lane>
        <Lane {...text.file}>
          <Reveal effect="wipe" className={LANE}>
            <Squares colors={COMPLETE} />
          </Reveal>
        </Lane>
      </div>
    </Section>
  );
}
