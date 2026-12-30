import { ExternalLink } from "@/shared/components/external-link";
import { Heading, Section } from "@/shared/components/section";
import type { SectionProps } from "@/shared/i18n";
import { links } from "@/shared/links";

import { content } from "./content";
import { endpoints, groups } from "./endpoints";

export function Api({ lang }: SectionProps) {
  const text = content[lang];
  const [route, scope, action] = text.columns;
  return (
    <Section id="api" className="flex flex-wrap gap-x-16 gap-y-12 pb-40">
      <div className="min-w-0 flex-[1_1_320px]">
        <Heading>{text.title}</Heading>
        <p className="mt-6 max-w-[24em]">
          {text.contract.before}
          <ExternalLink href={links.openapi} lang={lang} className="underline underline-offset-4">
            {text.contract.link}
          </ExternalLink>
          {text.contract.after}
        </p>
      </div>
      <div className="min-w-0 flex-[999_1_600px] max-sm:basis-full">
        {groups.map((group) => (
          <table key={group} className="mb-8 w-full table-fixed text-left text-[15px] max-sm:block">
            <caption className="text-left text-lg font-semibold">{text.groups[group]}</caption>
            <thead className="max-sm:sr-only">
              <tr>
                <th className="w-[44%] px-4 py-3 font-normal">{route}</th>
                <th className="w-[16%] px-4 py-3 font-normal">{scope}</th>
                <th className="px-4 py-3 font-normal">{action}</th>
              </tr>
            </thead>
            {/* On phones each row becomes two lines: route and scope, then the action. */}
            <tbody className="max-sm:block">
              {endpoints
                .filter((endpoint) => endpoint.group === group)
                .map((endpoint) => (
                  <tr
                    key={endpoint.id}
                    className="align-top odd:bg-tint max-sm:grid max-sm:grid-cols-[1fr_auto] max-sm:gap-x-4 max-sm:gap-y-1 max-sm:p-4 sm:[&>*]:px-4 sm:[&>*]:py-3"
                  >
                    <th
                      scope="row"
                      className="wrap-anywhere font-mono text-sm font-normal max-sm:text-[13px]"
                    >
                      {endpoint.route}
                    </th>
                    <td className="max-sm:text-mute">{text.scopes[endpoint.scope]}</td>
                    <td className="max-sm:col-span-full">{text.endpoints[endpoint.id]}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        ))}
      </div>
    </Section>
  );
}
