import type { ReactNode } from "react";
import { CheckSquare, X } from "lucide-react";
import { Button } from "@/components/ui/button";

interface BulkSelectionBarProps {
  selectedCount: number;
  visibleIds: string[];
  allFilteredIds: string[];
  selectedVisibleCount: number;
  entitySingular: string;
  entityPlural: string;
  onSelectAllFiltered: () => void;
  onClearSelection: () => void;
  onKeepVisibleOnly?: () => void;
  actions: ReactNode;
}

/**
 * Reusable multi-select action bar.
 * Displays selected count, fast Select All / Deselect All controls,
 * hidden-selection notice when filters change, and extensible action buttons.
 */
export function BulkSelectionBar({
  selectedCount,
  visibleIds,
  allFilteredIds,
  selectedVisibleCount,
  entitySingular,
  entityPlural,
  onSelectAllFiltered,
  onClearSelection,
  onKeepVisibleOnly,
  actions,
}: BulkSelectionBarProps) {
  if (selectedCount === 0) return null;

  const hiddenSelectedCount = Math.max(0, selectedCount - selectedVisibleCount);
  const allFilteredSelected =
    allFilteredIds.length > 0 && selectedCount >= allFilteredIds.length && hiddenSelectedCount === 0;
  const label = selectedCount === 1 ? entitySingular : entityPlural;

  return (
    <div className="sticky top-16 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-2.5 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-background/95">
      <div className="flex flex-wrap items-center gap-2.5 text-xs">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary px-2.5 py-1 font-semibold text-primary-foreground">
          <CheckSquare className="h-3.5 w-3.5" />
          {selectedCount} {label} selected
        </span>

        {allFilteredIds.length > visibleIds.length && !allFilteredSelected && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-primary hover:bg-primary/10"
            onClick={onSelectAllFiltered}
          >
            Select all {allFilteredIds.length} matching {entityPlural}
          </Button>
        )}

        {hiddenSelectedCount > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
            {hiddenSelectedCount} outside current view
            {onKeepVisibleOnly && (
              <button
                type="button"
                onClick={onKeepVisibleOnly}
                className="underline hover:no-underline cursor-pointer"
              >
                Keep visible only
              </button>
            )}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {actions}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground"
          onClick={onClearSelection}
        >
          <X className="mr-1 h-3.5 w-3.5" />
          Deselect all
        </Button>
      </div>
    </div>
  );
}
