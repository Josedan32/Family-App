"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useState } from "react";

import { IconChevronRight } from "@/components/ui/Icons";

export interface Column<Row> {
  header: string;
  cell: (row: Row) => React.ReactNode;
  align?: "start" | "end";
  /** Keep short values (dates, amounts) on one line. */
  nowrap?: boolean;
  /** Secondary detail: on a phone it lives in `mobileDetail` instead. */
  hideOnMobile?: boolean;
}

/**
 * A plain table for the "Tablas" view mode.
 *
 * On a phone it shows only the columns that matter — the rest are marked
 * `hideOnMobile` and summarized under the title by `mobileDetail` — so it
 * never needs sideways scrolling there.
 *
 * A row either opens its detail page (`rowHref`), runs an action of the
 * caller's (`rowAction`) or unfolds its card underneath (`renderExpanded`).
 */
export function DataTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
  rowHref,
  rowAction,
  renderExpanded,
  mobileDetail,
  rowClassName,
  rowStyle,
  bare = false,
}: {
  caption: string;
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  rowHref?: (row: Row) => string;
  /** Takes the place of `rowHref`. A row that gets none does not open. */
  rowAction?: (row: Row) => (() => void) | undefined;
  renderExpanded?: (row: Row) => React.ReactNode;
  mobileDetail?: (row: Row) => React.ReactNode;
  rowClassName?: (row: Row) => string;
  rowStyle?: (row: Row) => React.CSSProperties;
  /** Already inside a card that scrolls: no card of its own, header stays put. */
  bare?: boolean;
}) {
  const router = useRouter();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const hidden = (column: Column<Row>) => (column.hideOnMobile ? "hidden md:table-cell" : "");
  const opens = Boolean(rowHref || rowAction);
  const span = columns.length + (opens ? 1 : 0);

  return (
    <div className={bare ? "" : "hub-card overflow-hidden md:overflow-x-auto"}>
      <table className={`w-full border-collapse text-sm ${bare ? "" : "md:min-w-[36rem]"}`}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="text-left">
            {columns.map((column) => (
              <th
                key={column.header}
                scope="col"
                className={`whitespace-nowrap border-b border-border px-3 py-3 text-xs font-semibold text-text-muted ${
                  bare ? "sticky top-0 z-[1] bg-surface" : ""
                } ${
                  column.align === "end" ? "text-right" : ""
                } ${hidden(column)}`}
              >
                {column.header}
              </th>
            ))}
            {opens ? <th aria-hidden="true" className="w-6" /> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const key = rowKey(row);
            const open = openKey === key;
            const action = rowAction?.(row);
            const href = rowAction ? undefined : rowHref?.(row);
            const openRow = action ?? (href ? () => router.push(href) : undefined);
            return (
              <Fragment key={key}>
                <tr
                  style={rowStyle?.(row)}
                  onClick={
                    openRow
                      ? (event) => {
                          // The link or button in the first cell handles its own click.
                          if ((event.target as HTMLElement).closest("a, button")) return;
                          openRow();
                        }
                      : undefined
                  }
                  className={`border-b border-border last:border-b-0 ${
                    openRow ? "cursor-pointer active:bg-surface-sunken md:hover:bg-surface-sunken" : ""
                  } ${rowClassName?.(row) ?? ""}`}
                >
                  {columns.map((column, index) => (
                    <td
                      key={column.header}
                      className={`px-3 py-3 align-middle ${
                        column.align === "end" ? "text-right tabular" : ""
                      } ${column.nowrap ? "whitespace-nowrap" : ""} ${hidden(column)}`}
                    >
                      {index === 0 ? (
                        <div className="flex min-w-0 flex-col gap-0.5">
                          {href ? (
                            <Link href={href} className="font-semibold">
                              {column.cell(row)}
                            </Link>
                          ) : action ? (
                            <button
                              type="button"
                              onClick={action}
                              // Its touch height would otherwise stretch the row.
                              className="-my-2.5 text-left font-semibold md:-my-1.5"
                            >
                              {column.cell(row)}
                            </button>
                          ) : renderExpanded ? (
                            <button
                              type="button"
                              aria-expanded={open}
                              onClick={() => setOpenKey(open ? null : key)}
                              className="text-left font-semibold text-brand"
                            >
                              {column.cell(row)}
                            </button>
                          ) : (
                            <span className="font-semibold">{column.cell(row)}</span>
                          )}
                          {mobileDetail ? (
                            <span className="text-xs text-text-muted md:hidden">
                              {mobileDetail(row)}
                            </span>
                          ) : null}
                        </div>
                      ) : (
                        column.cell(row)
                      )}
                    </td>
                  ))}
                  {opens ? (
                    <td aria-hidden="true" className="w-6 pr-2 text-text-muted">
                      {openRow ? <IconChevronRight /> : null}
                    </td>
                  ) : null}
                </tr>
                {open && renderExpanded ? (
                  <tr className="border-b border-border bg-surface-sunken">
                    <td colSpan={span} className="p-3">
                      {renderExpanded(row)}
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
