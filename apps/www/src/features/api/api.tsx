import { ExternalLink } from "@/shared/components/external-link";
import { Heading, Section } from "@/shared/components/section";
import type { SectionProps } from "@/shared/i18n";
import { links } from "@/shared/links";

import { content } from "./content";
import { endpoints, groups } from "./endpoints";

const resources = groups.map((group) => ({
  group,
  id: `api-${group}`,
  items: endpoints.filter((endpoint) => endpoint.group === group),
}));

export function Api({ lang }: SectionProps) {
  const text = content[lang];
  const [route, scope, action] = text.columns;
  return (
    <Section
      id="api"
      className="grid items-start gap-x-16 gap-y-12 pb-40 lg:grid-cols-[minmax(0,2fr)_minmax(0,5fr)]"
    >
      {/* Stays in view, below the header, while the endpoints move. */}
      <div className="lg:sticky lg:top-28">
        <Heading>{text.title}</Heading>
        <p className="mt-6 max-w-[30em]">
          {text.contract.before}
          <ExternalLink href={links.openapi} lang={lang} className="underline underline-offset-4">
            {text.contract.link}
          </ExternalLink>
          {text.contract.after}
        </p>
        <nav aria-label={text.index} className="mt-8 max-lg:hidden">
          <ul className="border-t border-line">
            {resources.map(({ group, id, items }) => (
              <li key={group} className="border-b border-line">
                <a
                  href={`#${id}`}
                  className="flex justify-between py-2.5 text-mute transition-colors hover:text-ink"
                >
                  {text.groups[group]}
                  <span className="tabular-nums">{items.length}</span>
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <div className="flex min-w-0 flex-col gap-12">
        {resources.map(({ group, id, items }) => (
          <table
            key={group}
            id={id}
            className="w-full scroll-mt-28 table-fixed text-left text-[15px] max-sm:block"
          >
            <caption className="pb-3 text-left text-lg font-semibold max-sm:block">
              {text.groups[group]}
            </caption>
            <colgroup className="max-sm:hidden">
              <col className="w-[48%]" />
              <col className="w-24" />
              <col />
            </colgroup>
            <thead className="sr-only">
              <tr>
                <th>{route}</th>
                <th>{scope}</th>
                <th>{action}</th>
              </tr>
            </thead>
            {/* On phones each row becomes two lines: route and scope, then the action. */}
            <tbody className="max-sm:block">
              {items.map((endpoint) => {
                const [method, path] = endpoint.route.split(" ");
                return (
                  <tr
                    key={endpoint.id}
                    className="align-top odd:bg-tint max-sm:grid max-sm:grid-cols-[1fr_auto] max-sm:gap-x-4 max-sm:gap-y-1 max-sm:p-4 sm:[&>*]:px-4 sm:[&>*]:py-3"
                  >
                    <th scope="row" className="font-mono text-[13px] leading-[1.7] font-normal">
                      <span className="flex">
                        <span className="w-15 shrink-0 text-mute">{method}</span>{" "}
                        <span className="min-w-0 wrap-anywhere">{path}</span>
                      </span>
                    </th>
                    <td className="max-sm:text-mute">{text.scopes[endpoint.scope]}</td>
                    <td className="max-sm:col-span-full">{text.endpoints[endpoint.id]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ))}
      </div>
    </Section>
  );
}
