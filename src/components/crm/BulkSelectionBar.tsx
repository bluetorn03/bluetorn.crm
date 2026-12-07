import type { ReactNode } from "react";
import { CheckSquare, Square, X } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Compact "Select" toggle button placed in list headers.
 * Keeps checkboxes hidden by default until activated (or hovered on a row).
 */
export function SelectModeToggle({
  active,
  onToggle,
}: {
  active: boolean;
  onToggle: () => void;
}) {
  return (
    <Button
      type="button"
      variant={active ? "secondary" : "outline"}
      size="sm"
      onClick={onToggle}
      className={
        "h-7 px-2.5 text-xs font-medium " +
        (active ? "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15" : "")
      }
    >
      {active ? (
        <>
          <X className="mr-1 h-3.5 w-3.5" />
          Cancel
        </>
      ) : (
        <>
          <Square className="mr-1 h-3.5 w-3.5" />
          Select
        </>
      )}
    </Button>
  );
}

interface BulkSelectionBarProps {
  selectedCount: number;
  selectionMode: boolean;
  visibleIds: string[];
  allFilteredIds: string[];
  selectedVisibleCount: number;
  isAllPageSelected: boolean;
  entitySingular: string;
  entityPlural: string;
  onTogglePage: () => void;
  onSelectAllFiltered: () => void;
  onClearSelection: () => void;
  onKeepVisibleOnly?: () => void;
  actions: ReactNode;
}

/**
 * Reusable multi-select action bar.
 * - Clickable selected pill (`✓ N selected`) directly deselects all rows.
 * - Shows quick page-level and filtered-list selection actions when active.
 */
export function BulkSelectionBar({
  selectedCount,
  selectionMode,
  visibleIds,
  allFilteredIds,
  selectedVisibleCount,
  isAllPageSelected,
  entitySingular,
  entityPlural,
  onTogglePage,
  onSelectAllFiltered,
  onClearSelection,
  onKeepVisibleOnly,
  actions,
}: BulkSelectionBarProps) {
  if (selectedCount === 0 && !selectionMode) return null;

  const hiddenSelectedCount = Math.max(0, selectedCount - selectedVisibleCount);
  const allFilteredSelected =
    allFilteredIds.length > 0 && selectedCount >= allFilteredIds.length && hiddenSelectedCount === 0;
  const label = selectedCount === 1 ? entitySingular : entityPlural;

  return (
    <div className="sticky top-16 z-20 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-primary/30 bg-primary/5 px-3.5 py-2 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-background/95">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {selectedCount > 0 ? (
          <button
            type="button"
            onClick={onClearSelection}
            title="Click to deselect all"
            className="inline-flex items-center gap-1.5 rounded-full bg-primary px-2.5 py-1 font-semibold text-primary-foreground transition-colors hover:bg-primary/90 cursor-pointer"
          >
            <CheckSquare className="h-3.5 w-3.5" />
            <span>
              {selectedCount} {label} selected
            </span>
            <X className="h-3 w-3 opacity-80" />
          </button>
        ) : (
          <span className="text-xs font-medium text-muted-foreground">
            Select {entityPlural} below
          </span>
        )}

        {visibleIds.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-primary hover:bg-primary/10"
            onClick={onTogglePage}
          >
            {isAllPageSelected ? "Deselect page" : `Select page (${visibleIds.length})`}
          </Button>
        )}

        {allFilteredIds.length > visibleIds.length && !allFilteredSelected && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-primary hover:bg-primary/10"
            onClick={onSelectAllFiltered}
          >
            Select all {allFilteredIds.length}
          </Button>
        )}

        {hiddenSelectedCount > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
            {hiddenSelectedCount} hidden
            {onKeepVisibleOnly && (
              <button
                type="button"
                onClick={onKeepVisibleOnly}
                className="underline hover:no-underline cursor-pointer"
              >
                Keep visible
              </button>
            )}
          </span>
        )}
      </div>

      {selectedCount > 0 && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
