import { Heading, Section } from "@/shared/components/section";
import type { SectionProps } from "@/shared/i18n";

import { content } from "./content";
import { TallDiagram, WideDiagram } from "./diagram";
import { Pulses } from "./pulses";

// Browsers do not paint the gradients of a logo whose first copy is in a "display: none"
// block, so the diagram that does not fit is collapsed instead.
export function Inside({ lang }: SectionProps) {
  const text = content[lang];
  return (
    <Section id="inside">
      <Heading>{text.title}</Heading>
      <Pulses label={text.description}>
        <div className="max-xl:invisible max-xl:absolute max-xl:size-0 max-xl:overflow-hidden">
          <WideDiagram labels={text.labels} />
        </div>
        <div className="xl:invisible xl:absolute xl:size-0 xl:overflow-hidden">
          <TallDiagram labels={text.labels} />
        </div>
      </Pulses>
      <div className="mt-14 grid gap-x-12 gap-y-8 md:grid-cols-3">
        {text.notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
      </div>
    </Section>
  );
}
