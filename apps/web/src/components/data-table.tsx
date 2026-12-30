"use client";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@peru-ruc-lookup/ui/components/table";
import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import type { TableOptions } from "@tanstack/react-table";

interface ColumnMeta {
  /** For the header and the cells, for example to hide the column on phones. */
  className?: string;
}

// The server does the pages, the order and the filters, so the table needs no more features.
const features = tableFeatures({ columnMeta: {} as ColumnMeta });
type Features = typeof features;

export const columnsOf = <Row extends object>() => createColumnHelper<Features, Row>();

interface DataTableProps<Row extends object> {
  label: string;
  /** Keep them in a constant or in `useMemo`. */
  columns: TableOptions<Features, Row>["columns"];
  rows: Row[];
  rowId: (row: Row) => string;
  /** The rows are still those of the previous page or search. */
  stale?: boolean;
}

/** The rows of a page that the server has already prepared. */
export function DataTable<Row extends object>(props: DataTableProps<Row>) {
  const { label, columns, rows, rowId, stale = false } = props;
  const table = useTable({ features, columns, data: rows, getRowId: rowId });
  return (
    <div className={`border transition-opacity ${stale ? "opacity-50" : ""}`} aria-busy={stale}>
      <Table aria-label={label}>
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id}>
              {group.headers.map((header) => (
                <TableHead key={header.id} className={header.column.columnDef.meta?.className}>
                  <table.FlexRender header={header} />
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((row) => (
            <TableRow key={row.id}>
              {row.getAllCells().map((cell) => (
                <TableCell key={cell.id} className={cell.column.columnDef.meta?.className}>
                  <table.FlexRender cell={cell} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
