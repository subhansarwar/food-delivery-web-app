"use client";

import { useMemo, useState } from "react";
import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type RowSelectionState,
  type SortingState,
  useReactTable,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Download, Search } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { AppSelect } from "./app-select";
import { EmptyState } from "./empty-state";
import { cn } from "@/lib/utils";

export interface DataTableProps<T> {
  data: T[];
  columns: ColumnDef<T, unknown>[];
  /** Text used for the quick search; defaults to all string cell values. */
  searchText?: (row: T) => string;
  searchPlaceholder?: string;
  toolbar?: React.ReactNode;
  onRowClick?: (row: T) => void;
  onExport?: (rows: T[]) => void;
  pageSize?: number;
  initialSort?: SortingState;
  emptyTitle?: string;
  emptyDescription?: string;
  selectable?: boolean;
  getRowId?: (row: T) => string;
  onSelectionChange?: (rows: T[]) => void;
  bulkActions?: (rows: T[], clear: () => void) => React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  dense?: boolean;
  hideSearch?: boolean;
  initialSearch?: string;
}

export function DataTable<T>({
  data,
  columns,
  searchText,
  searchPlaceholder = "Search…",
  toolbar,
  onRowClick,
  onExport,
  pageSize = 15,
  initialSort = [],
  emptyTitle = "No records found",
  emptyDescription = "Try adjusting the search or filters.",
  selectable,
  getRowId,
  bulkActions,
  footer,
  className,
  dense,
  hideSearch,
  initialSearch = "",
}: DataTableProps<T>) {
  const [sorting, setSorting] = useState<SortingState>(initialSort);
  const [query, setQuery] = useState(initialSearch);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return data;
    const terms = q.split(/\s+/);
    return data.filter((row) => {
      const text = (searchText ? searchText(row) : JSON.stringify(row)).toLowerCase();
      return terms.every((t) => text.includes(t));
    });
  }, [data, query, searchText]);

  const allColumns = useMemo<ColumnDef<T, unknown>[]>(() => {
    if (!selectable) return columns;
    return [
      {
        id: "__select",
        header: ({ table }) => (
          <Checkbox
            aria-label="Select all on page"
            checked={table.getIsAllPageRowsSelected()}
            indeterminate={table.getIsSomePageRowsSelected()}
            onCheckedChange={(v) => table.toggleAllPageRowsSelected(!!v)}
          />
        ),
        cell: ({ row }) => (
          <Checkbox aria-label="Select row" checked={row.getIsSelected()} onCheckedChange={(v) => row.toggleSelected(!!v)} onClick={(e) => e.stopPropagation()} />
        ),
        enableSorting: false,
        size: 32,
      },
      ...columns,
    ];
  }, [columns, selectable]);

  // TanStack Table returns non-memoizable functions; this is expected.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: filtered,
    columns: allColumns,
    state: { sorting, rowSelection },
    onSortingChange: setSorting,
    onRowSelectionChange: setRowSelection,
    getRowId,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize } },
    autoResetPageIndex: true,
  });

  const selected = table.getSelectedRowModel().rows.map((r) => r.original);
  const { pageIndex, pageSize: size } = table.getState().pagination;
  const total = filtered.length;
  const from = total === 0 ? 0 : pageIndex * size + 1;
  const to = Math.min(total, (pageIndex + 1) * size);

  return (
    <div className={cn("rounded-xl border bg-card shadow-xs", className)}>
      {(!hideSearch || toolbar || onExport) && (
        <div className="no-print flex flex-col gap-2 border-b p-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            {!hideSearch && (
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={searchPlaceholder} className="h-8 pl-8" aria-label="Search table" />
              </div>
            )}
            {toolbar}
          </div>
          <div className="flex items-center gap-2">
            {selectable && selected.length > 0 && bulkActions?.(selected, () => setRowSelection({}))}
            {onExport && (
              <Button variant="outline" size="sm" onClick={() => onExport(table.getSortedRowModel().rows.map((r) => r.original))}>
                <Download /> Export
              </Button>
            )}
          </div>
        </div>
      )}
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id} className="hover:bg-transparent">
                {hg.headers.map((header) => {
                  const canSort = header.column.getCanSort();
                  const sorted = header.column.getIsSorted();
                  const align = (header.column.columnDef.meta as { align?: string } | undefined)?.align;
                  return (
                    <TableHead key={header.id} className={cn("h-9 bg-muted/40 text-xs font-medium text-muted-foreground", align === "right" && "text-right")} style={{ width: header.column.columnDef.size !== 150 ? header.column.columnDef.size : undefined }}>
                      {header.isPlaceholder ? null : canSort ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className={cn("inline-flex items-center gap-1 hover:text-foreground", align === "right" && "flex-row-reverse")}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {sorted === "asc" ? <ArrowUp className="size-3" /> : sorted === "desc" ? <ArrowDown className="size-3" /> : <ArrowUpDown className="size-3 opacity-40" />}
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={allColumns.length}>
                  <EmptyState title={emptyTitle} description={emptyDescription} />
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  data-state={row.getIsSelected() ? "selected" : undefined}
                  className={cn(onRowClick && "cursor-pointer")}
                  onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                  onKeyDown={onRowClick ? (e) => e.key === "Enter" && onRowClick(row.original) : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                >
                  {row.getVisibleCells().map((cell) => {
                    const align = (cell.column.columnDef.meta as { align?: string } | undefined)?.align;
                    return (
                      <TableCell key={cell.id} className={cn(dense ? "py-1.5" : "py-2.5", "text-sm", align === "right" && "tabular text-right")}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      {footer}
      <div className="no-print flex flex-col items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground sm:flex-row">
        <span>
          {total === 0 ? "No rows" : `Showing ${from}–${to} of ${total}`}
          {selectable && selected.length > 0 && ` · ${selected.length} selected`}
        </span>
        <div className="flex items-center gap-2">
          <AppSelect
            size="sm"
            aria-label="Rows per page"
            value={String(size)}
            onChange={(v) => table.setPageSize(Number(v))}
            options={[10, 15, 25, 50, 100].map((n) => ({ value: String(n), label: `${n} / page` }))}
            className="w-28"
          />
          <Button variant="outline" size="icon-sm" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()} aria-label="Previous page">
            <ChevronLeft />
          </Button>
          <span className="tabular min-w-16 text-center">
            {pageIndex + 1} / {Math.max(1, table.getPageCount())}
          </span>
          <Button variant="outline" size="icon-sm" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()} aria-label="Next page">
            <ChevronRight />
          </Button>
        </div>
      </div>
    </div>
  );
}
