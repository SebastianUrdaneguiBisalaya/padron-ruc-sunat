"use client";

import { formatNumber } from "@peru-ruc-lookup/i18n";
import { bulkTexts } from "@peru-ruc-lookup/i18n/web/bulk";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@peru-ruc-lookup/ui/components/empty";
import { Field, FieldError, FieldLabel } from "@peru-ruc-lookup/ui/components/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@peru-ruc-lookup/ui/components/select";
import { FileSpreadsheet, Upload } from "lucide-react";
import { useState } from "react";
import { ErrorCode, useDropzone } from "react-dropzone";
import type { FileRejection } from "react-dropzone";
import { toast } from "sonner";

import { ProgressText } from "@/components/progress-text";
import { useLang } from "@/providers/lang-provider";

import { parseCsv, readFile } from "./csv";
import type { CsvTable } from "./csv";
import { MAX_FILE_BYTES } from "./schemas";

type Problem = keyof (typeof bulkTexts)["en"]["fileProblems"];

const TOAST = "bulk-file";

/** The two ways to give the list have the same height, whatever they contain. */
export const HEIGHT = "h-60 md:h-96";

function problemOf([rejection]: FileRejection[]): Problem {
  const code = rejection?.errors[0]?.code;
  if (code === ErrorCode.FileTooLarge) return "tooLarge";
  return code === ErrorCode.TooManyFiles ? "tooMany" : "wrongType";
}

interface FileFieldProps {
  table: CsvTable | null;
  column: number;
  onTable: (table: CsvTable | null) => void;
  onColumn: (column: number) => void;
}

/** Drop or choose a CSV file. It is read in the browser and never sent. */
export function FileField({ table, column, onTable, onColumn }: FileFieldProps) {
  const lang = useLang();
  const texts = bulkTexts[lang];
  const [problem, setProblem] = useState<Problem | null>(null);
  const [reading, setReading] = useState(false);

  async function read(file: File) {
    const progress = (done: number) => (
      <ProgressText label={texts.reading(file.name)} value={done * 100} />
    );
    setReading(true);
    toast.loading(progress(0), { id: TOAST });
    try {
      const text = await readFile(file, (done) => toast.loading(progress(done), { id: TOAST }));
      const next = parseCsv(file.name, text);
      if (next.rows.length === 0) {
        toast.dismiss(TOAST);
        setProblem("empty");
        return;
      }
      onTable(next);
      toast.success(<ProgressText label={texts.read(file.name)} value={100} />, { id: TOAST });
    } catch {
      toast.dismiss(TOAST);
      setProblem("unreadable");
    } finally {
      setReading(false);
    }
  }

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    accept: { "text/csv": [".csv"] },
    maxSize: MAX_FILE_BYTES,
    multiple: false,
    disabled: reading,
    // The button inside is what the keyboard uses. With a file, a click is for its options.
    noKeyboard: true,
    noClick: table !== null,
    onDrop: (files: File[], rejections) => {
      const [file] = files;
      setProblem(file ? null : problemOf(rejections));
      if (file) void read(file);
    },
  });

  const names = Array.from(
    { length: table?.columns ?? 0 },
    (_, index) => table?.header?.[index]?.trim() || texts.columnNumber(index + 1),
  );
  return (
    <Field data-invalid={problem !== null}>
      <FieldLabel htmlFor="file">{texts.upload}</FieldLabel>
      <Empty
        {...getRootProps()}
        className={`flex-none overflow-y-auto border transition-colors ${HEIGHT} ${
          isDragActive ? "border-foreground bg-muted" : "border-input"
        } ${table ? "border-solid" : "cursor-pointer hover:bg-muted/50"}`}
      >
        <input {...getInputProps({ id: "file" })} />
        <EmptyHeader className="max-w-full">
          <EmptyMedia variant="icon">
            {table ? <FileSpreadsheet aria-hidden /> : <Upload aria-hidden />}
          </EmptyMedia>
          <EmptyTitle className="max-w-full break-all">
            {table ? table.name : isDragActive ? texts.drop : texts.drag}
          </EmptyTitle>
          <EmptyDescription>
            {table ? texts.rows(formatNumber(lang, table.rows.length)) : texts.limits}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          {table ? (
            <>
              <FieldLabel htmlFor="column">{texts.column}</FieldLabel>
              <Select
                items={names.map((label, value) => ({ label, value }))}
                value={column}
                onValueChange={(next) => next !== null && onColumn(next)}
              >
                <SelectTrigger id="column" className="w-56 max-w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {names.map((name, index) => (
                    // oxlint-disable-next-line react/no-array-index-key -- names can repeat
                    <SelectItem key={index} value={index}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant="ghost" onClick={() => onTable(null)}>
                {texts.remove}
              </Button>
            </>
          ) : (
            // Its click reaches the area, which opens the files.
            <Button variant="outline" disabled={reading}>
              {texts.choose}
            </Button>
          )}
        </EmptyContent>
      </Empty>
      {problem && <FieldError>{texts.fileProblems[problem]}</FieldError>}
    </Field>
  );
}
