import { formatNumber } from "@peru-ruc-lookup/i18n";
import { bulkTexts } from "@peru-ruc-lookup/i18n/web/bulk";
import { tableTexts } from "@peru-ruc-lookup/i18n/web/table";
import { taxpayerTexts } from "@peru-ruc-lookup/i18n/web/taxpayers";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import { Select, SelectTrigger, SelectValue } from "@peru-ruc-lookup/ui/components/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@peru-ruc-lookup/ui/components/table";
import { ChevronLeft, ChevronRight, Download, PanelLeftIcon } from "lucide-react";

import { Heading, Section } from "@/shared/components/section";
import type { SectionProps } from "@/shared/i18n";

import { content } from "./content";
import { page, rows, total } from "./rows";
import { Sidebar } from "./sidebar";
import { StatusBadge, Value, outcomeTones } from "./status-badge";

export function Preview({ lang }: SectionProps) {
  const text = content[lang];
  return (
    <Section id="bulk">
      <div className="grid items-end gap-x-16 gap-y-5 md:grid-cols-2">
        <Heading>{text.title}</Heading>
        <p>{text.summary}</p>
      </div>
      <figure className="mt-12">
        {/* A window as wide as its container: the view adapts to it as it does to a screen. */}
        <div
          inert
          className="@container overflow-hidden bg-background text-foreground shadow-bar max-sm:h-[42rem]"
        >
          <div className="relative flex h-10 items-center gap-2 border-b bg-muted px-4">
            <span className="size-2.5 bg-step-1" />
            <span className="size-2.5 bg-step-1" />
            <span className="size-2.5 bg-step-1" />
            <span className="absolute left-1/2 -translate-x-1/2 text-xs text-muted-foreground">
              ruc.example.com/bulk
            </span>
          </div>
          <div className="flex">
            <Sidebar lang={lang} />
            <div className="min-w-0 flex-1">
              <div className="flex h-14 items-center border-b px-4 @3xl:hidden">
                <Button variant="ghost" size="icon-sm">
                  <PanelLeftIcon />
                </Button>
              </div>
              <div className="flex flex-col gap-6 p-4 @3xl:p-8">
                <Bulk lang={lang} />
              </div>
            </div>
          </div>
        </div>
        <figcaption className="mt-4 text-sm text-mute">{text.caption}</figcaption>
      </figure>
    </Section>
  );
}

/** The results of a bulk lookup, with the classes and the texts of the web platform. */
function Bulk({ lang }: SectionProps) {
  const text = bulkTexts[lang];
  const pager = tableTexts[lang];
  const { fields } = taxpayerTexts[lang];
  const format = (value: number) => formatNumber(lang, value);
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-xl font-semibold tracking-tight">{text.title}</p>
          <p className="text-sm text-muted-foreground">{text.description}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline">{text.another}</Button>
          <Button>
            <Download />
            {text.export}
          </Button>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <Select items={[{ value: null, label: `${text.all} (${format(total)})` }]} value={null}>
          <SelectTrigger className="w-56 max-w-full">
            <SelectValue />
          </SelectTrigger>
        </Select>
        <div className="border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{fields.ruc}</TableHead>
                <TableHead>{text.result}</TableHead>
                <TableHead>{fields.name}</TableHead>
                <TableHead className="@max-3xl:hidden">{fields.status}</TableHead>
                <TableHead className="@max-5xl:hidden">{fields.condition}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(({ ruc, result, name, status, condition }) => (
                <TableRow key={ruc}>
                  <TableCell className="max-w-32 truncate tabular-nums">{ruc}</TableCell>
                  <TableCell>
                    <StatusBadge tone={outcomeTones[result]}>{text.outcomes[result]}</StatusBadge>
                  </TableCell>
                  <TableCell className="whitespace-normal">{name ?? "—"}</TableCell>
                  <TableCell className="@max-3xl:hidden">
                    <Value value={status} />
                  </TableCell>
                  <TableCell className="@max-5xl:hidden">
                    <Value value={condition} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <div className="flex items-center justify-between gap-4 text-xs text-muted-foreground">
          <span>{pager.range(format(total - rows.length + 1), format(total), format(total))}</span>
          <div className="flex items-center gap-2">
            <span>{pager.page(format(page), format(page))}</span>
            <Button variant="outline" size="icon">
              <ChevronLeft />
            </Button>
            <Button disabled variant="outline" size="icon">
              <ChevronRight />
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
