import { bulkTexts } from "@peru-ruc-lookup/i18n/web/bulk";
import { tableTexts } from "@peru-ruc-lookup/i18n/web/table";
import { taxpayerTexts } from "@peru-ruc-lookup/i18n/web/taxpayers";
import { Badge } from "@peru-ruc-lookup/ui/components/badge";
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
import { ChevronLeft, ChevronRight, Download } from "lucide-react";

import { Heading, Section } from "@/shared/components/section";
import type { SectionProps } from "@/shared/i18n";

import { content } from "./content";

const rows = [
  ["20987654008", "found", "TALLERES NIEBLA SUR S.A.C.", "ACTIVO", "HABIDO"],
  ["20987654016", "found", "PAPELERA LOMA AZUL E.I.R.L.", "ACTIVO", "NO HABIDO"],
  ["20987654024", "not_found"],
  ["20987654032", "found", "CAFÉ LOMA AZUL S.A.C.", "ACTIVO", "HABIDO"],
  ["20987654", "invalid"],
  ["20987654059", "found", "TEXTILES BRUMA NORTE S.A.", "BAJA DEFINITIVA", "HABIDO"],
] as const;

export function Preview({ lang }: SectionProps) {
  const text = content[lang];
  const bulk = bulkTexts[lang];
  const pager = tableTexts[lang];
  const { fields } = taxpayerTexts[lang];
  const count = String(rows.length);
  return (
    <Section id="bulk">
      <div className="grid items-end gap-5 md:grid-cols-2">
        <Heading>{text.title}</Heading>
        <p>{text.summary}</p>
      </div>
      <figure className="mt-10">
        <div inert className="overflow-hidden rounded-xl bg-white shadow-bar [&_*]:border-line">
          <div className="relative flex h-11 items-center gap-2 border-b bg-ground px-4">
            <span className="size-3 rounded-full bg-[#ff5f57]" />
            <span className="size-3 rounded-full bg-[#febc2e]" />
            <span className="size-3 rounded-full bg-[#28c840]" />
            <span className="absolute left-1/2 -translate-x-1/2 text-xs font-medium whitespace-nowrap text-mute">
              Peru RUC Lookup
            </span>
          </div>
          <div className="p-3 sm:p-8 lg:p-12">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-xl font-semibold">{bulk.title}</h3>
                <p className="text-sm text-mute">{bulk.description}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline">{bulk.another}</Button>
                <Button className="bg-ink text-white">
                  <Download />
                  {bulk.export}
                </Button>
              </div>
            </div>
            <Select>
              <SelectTrigger className="mb-3 w-56" aria-label={bulk.filter}>
                <SelectValue>
                  {bulk.all} ({count})
                </SelectValue>
              </SelectTrigger>
            </Select>
            <div className="border">
              <Table className="max-md:table-fixed max-sm:text-[10px] max-sm:[&_td]:px-1 max-sm:[&_th]:px-1">
                <TableHeader className="bg-ground">
                  <TableRow>
                    <TableHead className="max-md:w-[30%]">{fields.ruc}</TableHead>
                    <TableHead className="max-md:w-[34%]">{bulk.result}</TableHead>
                    <TableHead className="whitespace-normal">{fields.name}</TableHead>
                    <TableHead className="max-md:hidden">{fields.status}</TableHead>
                    <TableHead className="max-lg:hidden">{fields.condition}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map(([ruc, result, name, status, condition]) => (
                    <TableRow key={ruc}>
                      <TableCell className="tabular-nums">{ruc}</TableCell>
                      {[
                        { field: "result", value: bulk.outcomes[result], className: "" },
                        {
                          field: "name",
                          value: name,
                          className: "whitespace-normal wrap-anywhere",
                        },
                        { field: "status", value: status, className: "max-md:hidden" },
                        { field: "condition", value: condition, className: "max-lg:hidden" },
                      ].map(({ field, value, className }) => (
                        <TableCell key={field} className={className}>
                          {value && field !== "name" ? (
                            <Badge className="h-auto gap-1.5 border-0 bg-tint font-normal whitespace-normal text-ink max-sm:px-1 max-sm:text-[10px]">
                              <span className="size-1.5 shrink-0 bg-mute" />
                              {value}
                            </Badge>
                          ) : (
                            (value ?? "—")
                          )}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-mute">
              <span>{pager.range("1", count, count)}</span>
              <div className="flex items-center gap-2">
                {pager.page("1", "1")}
                <Button disabled variant="outline" size="icon">
                  <ChevronLeft />
                </Button>
                <Button disabled variant="outline" size="icon">
                  <ChevronRight />
                </Button>
              </div>
            </div>
          </div>
        </div>
        <figcaption className="mt-4 text-center text-sm text-mute">{text.caption}</figcaption>
      </figure>
    </Section>
  );
}
