import { Heading, Section } from "@/shared/components/section";
import type { SectionProps } from "@/shared/i18n";

import { content } from "./content";

export function Features({ lang }: SectionProps) {
  const text = content[lang];
  return (
    <Section id="features">
      <Heading>{text.title}</Heading>
      <dl className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
        {text.items.map(([name, description]) => (
          <div key={name} className="border-t border-line pt-5">
            <dt className="flex items-center gap-3 text-lg font-semibold">
              <span className="size-2 bg-ink" />
              {name}
            </dt>
            <dd className="mt-3 text-mute">{description}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}
