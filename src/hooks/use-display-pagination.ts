import { useEffect, useMemo, useState } from "react";

const BASE_PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

/**
 * Computes the available display limit options:
 * Always includes [10, 25, 50, 100], and automatically appends `totalCount`
 * when `totalCount > 100`.
 */
export function buildPageSizeOptions(totalCount: number): number[] {
  const opts: number[] = [...BASE_PAGE_SIZE_OPTIONS];
  if (totalCount > 100) {
    opts.push(totalCount);
  }
  return opts;
}

/**
 * Client-side display pagination hook that defaults to 10 records,
 * automatically clamps page bounds when filters shrink results,
 * and preserves full filtered data for counts, exports, and totals.
 */
export function useDisplayPagination<T>(items: T[], defaultPageSize = 10) {
  const [pageSize, setPageSize] = useState<number>(defaultPageSize);
  const [page, setPage] = useState<number>(1);
  const [showingAll, setShowingAll] = useState<boolean>(false);

  const totalCount = items.length;
  const pageSizeOptions = useMemo(() => buildPageSizeOptions(totalCount), [totalCount]);

  // If user explicitly picked the dynamic "totalCount" option (>100), keep tracking latest total
  const effectivePageSize = showingAll && totalCount > 100 ? totalCount : pageSize;
  const totalPages = Math.max(1, Math.ceil(totalCount / Math.max(1, effectivePageSize)));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (page !== safePage) {
      setPage(safePage);
    }
  }, [page, safePage]);

  const paginatedItems = useMemo(() => {
    if (totalCount === 0) return [];
    const startIdx = (safePage - 1) * effectivePageSize;
    return items.slice(startIdx, startIdx + effectivePageSize);
  }, [items, safePage, effectivePageSize, totalCount]);

  const startItem = totalCount === 0 ? 0 : (safePage - 1) * effectivePageSize + 1;
  const endItem = Math.min(totalCount, safePage * effectivePageSize);

  const handlePageSizeChange = (nextSize: number) => {
    if (totalCount > 100 && nextSize === totalCount) {
      setShowingAll(true);
      setPageSize(nextSize);
    } else {
      setShowingAll(false);
      setPageSize(nextSize);
    }
    setPage(1);
  };

  const resetPage = () => setPage(1);

  return {
    page: safePage,
    setPage,
    pageSize: effectivePageSize,
    pageSizeOptions,
    totalCount,
    totalPages,
    startItem,
    endItem,
    paginatedItems,
    handlePageSizeChange,
    resetPage,
  };
}
