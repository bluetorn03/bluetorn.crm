import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

interface DisplayRecordsHeaderProps {
  totalCount: number;
  startItem: number;
  endItem: number;
  pageSize: number;
  pageSizeOptions: number[];
  onPageSizeChange: (nextSize: number) => void;
  entitySingular: string;
  entityPlural: string;
  leftExtra?: React.ReactNode;
  rightExtra?: React.ReactNode;
}

/**
 * Unified top summary & "Display records" limit selector bar.
 * Defaults to 10 records and automatically includes the total record count
 * when totalCount > 100.
 */
export function DisplayRecordsHeader({
  totalCount,
  startItem,
  endItem,
  pageSize,
  pageSizeOptions,
  onPageSizeChange,
  entitySingular,
  entityPlural,
  leftExtra,
  rightExtra,
}: DisplayRecordsHeaderProps) {
  const label = totalCount === 1 ? entitySingular : entityPlural;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-border bg-muted/30 text-xs">
      <div className="flex flex-wrap items-center gap-3">
        {leftExtra}

        <span className="text-muted-foreground">
          {totalCount > 10 ? (
            <>
              Showing{" "}
              <strong className="text-foreground">
                {startItem}–{endItem}
              </strong>{" "}
              of Total: <strong className="text-foreground">{totalCount}</strong> {label}
            </>
          ) : (
            <>
              Showing <strong className="text-foreground">{totalCount}</strong> {label}
            </>
          )}
        </span>

        {totalCount > 10 && (
          <div className="flex items-center gap-1.5">
            <select
              aria-label="Display records"
              value={String(pageSize)}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="rounded-md border border-border bg-background px-2 py-1 text-xs font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer h-7"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
            <span className="text-muted-foreground whitespace-nowrap">Display records</span>
          </div>
        )}
      </div>

      {rightExtra && <div className="flex items-center gap-2">{rightExtra}</div>}
    </div>
  );
}

interface PaginationFooterProps {
  page: number;
  totalPages: number;
  totalCount: number;
  startItem: number;
  endItem: number;
  onPageChange: (nextPage: number) => void;
}

/**
 * Clean pagination footer shown whenever filtered records exceed the selected page size.
 */
export function PaginationFooter({
  page,
  totalPages,
  totalCount,
  startItem,
  endItem,
  onPageChange,
}: PaginationFooterProps) {
  if (totalPages <= 1) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-4 py-2.5 text-xs">
      <span className="text-muted-foreground">
        Showing <strong className="text-foreground">{startItem}</strong>–
        <strong className="text-foreground">{endItem}</strong> of{" "}
        <strong className="text-foreground">{totalCount}</strong> records · Page{" "}
        <strong className="text-foreground">{page}</strong> of{" "}
        <strong className="text-foreground">{totalPages}</strong>
      </span>
      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2.5 text-xs"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
        >
          <ChevronLeft className="mr-1 h-3.5 w-3.5" />
          Previous
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2.5 text-xs"
          disabled={page >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
        >
          Next
          <ChevronRight className="ml-1 h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
