import { useCallback, useMemo, useState } from "react";

/**
 * Generic multi-select state manager usable across any CRM table, list, or card grid.
 * Supports explicit selection mode, hover-to-select, toggling individual items,
 * select-all / deselect-all on any ID subset, and extensible bulk actions.
 */
export function useBulkSelection() {
  const [selectedSet, setSelectedSet] = useState<Set<string>>(() => new Set());
  const [selectionMode, setSelectionMode] = useState(false);

  const selectedIds = useMemo(() => Array.from(selectedSet), [selectedSet]);
  const selectedCount = selectedSet.size;
  const showCheckboxes = selectionMode || selectedCount > 0;

  const isSelected = useCallback((id: string) => selectedSet.has(id), [selectedSet]);

  const toggleItem = useCallback((id: string) => {
    setSelectedSet((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const selectAll = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setSelectedSet((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.add(id);
      return next;
    });
  }, []);

  const deselectAll = useCallback((ids?: string[]) => {
    if (!ids) {
      setSelectedSet(new Set());
      setSelectionMode(false);
      return;
    }
    setSelectedSet((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set(prev);
      for (const id of ids) next.delete(id);
      return next;
    });
  }, []);

  const replaceSelection = useCallback((ids: string[]) => {
    setSelectedSet(new Set(ids));
    if (ids.length === 0) {
      setSelectionMode(false);
    }
  }, []);

  const toggleSelectionMode = useCallback(() => {
    setSelectionMode((prev) => {
      if (prev) {
        setSelectedSet(new Set());
        return false;
      }
      return true;
    });
  }, []);

  const isAllSelected = useCallback(
    (ids: string[]) => ids.length > 0 && ids.every((id) => selectedSet.has(id)),
    [selectedSet],
  );

  const isIndeterminate = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return false;
      let count = 0;
      for (const id of ids) {
        if (selectedSet.has(id)) count++;
      }
      return count > 0 && count < ids.length;
    },
    [selectedSet],
  );

  const toggleAll = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setSelectedSet((prev) => {
      const allIn = ids.every((id) => prev.has(id));
      const next = new Set(prev);
      if (allIn) {
        for (const id of ids) next.delete(id);
      } else {
        for (const id of ids) next.add(id);
      }
      return next;
    });
  }, []);

  const countSelectedIn = useCallback(
    (ids: string[]) => {
      let count = 0;
      for (const id of ids) {
        if (selectedSet.has(id)) count++;
      }
      return count;
    },
    [selectedSet],
  );

  return {
    selectedSet,
    selectedIds,
    selectedCount,
    selectionMode,
    showCheckboxes,
    setSelectionMode,
    toggleSelectionMode,
    isSelected,
    toggleItem,
    selectAll,
    deselectAll,
    replaceSelection,
    toggleAll,
    isAllSelected,
    isIndeterminate,
    countSelectedIn,
  };
}
