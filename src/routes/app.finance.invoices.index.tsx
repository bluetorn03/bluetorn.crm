import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { FileText, Plus, Search, Trash2, Users, X } from "lucide-react";
import { PageHeader } from "@/components/common/PageHeader";
import { SectionCard } from "@/components/common/SectionCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState } from "@/components/common/EmptyState";
import { DataState } from "@/components/common/DataState";
import {
  DisplayRecordsHeader,
  PaginationFooter,
} from "@/components/common/DisplayRecordsBar";
import { PermissionGate } from "@/components/app/PermissionGate";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { BulkSelectionBar, SelectModeToggle } from "@/components/crm/BulkSelectionBar";
import { BulkAssignDialog } from "@/components/crm/BulkAssignDialog";
import { BulkDeleteDialog } from "@/components/crm/BulkDeleteDialog";
import { listInvoices, listMembers, qk } from "@/lib/crm-api";
import { useSession } from "@/hooks/use-session";
import { useBulkSelection } from "@/hooks/use-bulk-selection";
import { useDisplayPagination } from "@/hooks/use-display-pagination";
import { formatMoney, formatDate, parseDbUtcTimestamp } from "@/lib/format";

export const Route = createFileRoute("/app/finance/invoices/")({
  head: () => ({
    meta: [
      { title: "Invoices · BLUETORN CRM" },
      { name: "description", content: "Create, send and track tax invoices for your customers." },
      { property: "og:title", content: "Invoices · BLUETORN CRM" },
      { property: "og:description", content: "Create, send and track tax invoices." },
    ],
  }),
  component: InvoicesPage,
});

function InvoicesPage() {
  return (
    <PermissionGate requires={["finance.view", "manage.finance"]}>
      <InvoicesContent />
    </PermissionGate>
  );
}

function InvoicesContent() {
  const { workspace, can, role, dbRole, isViewingAs } = useSession();

  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [assignedFilter, setAssignedFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [bulkAssignOpen, setBulkAssignOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  const selection = useBulkSelection();

  const invoicesQuery = useQuery({
    queryKey: qk.invoices(workspace.id),
    queryFn: () => listInvoices(workspace.id),
    enabled: !!workspace.id,
  });

  const membersQuery = useQuery({
    queryKey: qk.members(workspace.id),
    queryFn: () => listMembers(workspace.id),
    enabled: !!workspace.id,
    staleTime: 5 * 60 * 1000,
  });

  const canCreate = can("finance.invoices.create");
  const canAssignInvoices =
    !isViewingAs &&
    dbRole !== "employee" &&
    role !== "Employee" &&
    can("finance.invoices.edit");
  const canBulkSelect = !isViewingAs;

  const filteredInvoices = useMemo(() => {
    const list = invoicesQuery.data ?? [];
    return list.filter((inv) => {
      const isOverdue =
        inv.due_date &&
        new Date(inv.due_date).getTime() < Date.now() &&
        inv.status !== "Paid" &&
        inv.status !== "Cancelled" &&
        inv.status !== "Draft";
      const displayStatus = isOverdue ? "Overdue" : inv.status;

      if (statusFilter !== "All" && displayStatus !== statusFilter) return false;

      if (assignedFilter !== "all") {
        if (assignedFilter === "unassigned" && inv.assigned_to) return false;
        if (assignedFilter !== "unassigned" && inv.assigned_to !== assignedFilter) return false;
      }

      if (q) {
        const qLower = q.toLowerCase();
        const matchesNum = (inv.invoice_number || "").toLowerCase().includes(qLower);
        const matchesCust = (inv.customer_name || "").toLowerCase().includes(qLower);
        const matchesAssignee = (inv.assignee_name || "").toLowerCase().includes(qLower);
        if (!matchesNum && !matchesCust && !matchesAssignee) return false;
      }

      if (dateFrom || dateTo) {
        const ts = parseDbUtcTimestamp(inv.issue_date || inv.created_at);
        if (!ts) return false;
        const dateStr = ts.toISOString().slice(0, 10);
        if (dateFrom && dateStr < dateFrom) return false;
        if (dateTo && dateStr > dateTo) return false;
      }

      return true;
    });
  }, [invoicesQuery.data, statusFilter, assignedFilter, q, dateFrom, dateTo]);

  const pagination = useDisplayPagination(filteredInvoices, 10);
  const assignableVisibleIds = useMemo(
    () => pagination.paginatedItems.filter((i) => i.status !== "Cancelled").map((i) => i.id),
    [pagination.paginatedItems],
  );
  const assignableFilteredIds = useMemo(
    () => filteredInvoices.filter((i) => i.status !== "Cancelled").map((i) => i.id),
    [filteredInvoices],
  );
  const totalFilteredAmount = useMemo(
    () => filteredInvoices.reduce((sum, inv) => sum + Number(inv.total || 0), 0),
    [filteredInvoices],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tax Invoices"
        description="Manage customer billing, GST breakdowns, payments, and statutory documents."
        actions={
          canCreate && (
            <Button asChild size="sm">
              <Link to="/app/finance/invoices/new">
                <Plus className="mr-1.5 h-4 w-4" /> New Invoice
              </Link>
            </Button>
          )
        }
      />

      {/* Filter and Search Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="text-muted-foreground absolute top-2.5 left-3 h-4 w-4" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search invoice #, customer..."
            className="pl-9 h-9 text-xs"
          />
        </div>

        {/* Status Filter */}
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer h-9"
        >
          <option value="All">All Statuses</option>
          <option value="Draft">Draft</option>
          <option value="Issued">Issued</option>
          <option value="Sent">Sent</option>
          <option value="Partially Paid">Partially Paid</option>
          <option value="Paid">Paid</option>
          <option value="Overdue">Overdue</option>
          <option value="Cancelled">Cancelled</option>
        </select>

        {/* Assignee Filter */}
        <select
          value={assignedFilter}
          onChange={(e) => setAssignedFilter(e.target.value)}
          className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer h-9"
        >
          <option value="all">All Owners</option>
          <option value="unassigned">Unassigned</option>
          {(membersQuery.data ?? []).map((m) => (
            <option key={m.id} value={m.id}>
              {m.full_name}
            </option>
          ))}
        </select>

        {/* Date range filter: From */}
        <div className="flex items-center gap-1">
          <label className="text-muted-foreground text-xs whitespace-nowrap">From</label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              if (dateTo && e.target.value && dateTo < e.target.value) setDateTo("");
            }}
            className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer h-9"
          />
        </div>

        {/* Date range filter: To */}
        <div className="flex items-center gap-1">
          <label className="text-muted-foreground text-xs whitespace-nowrap">To</label>
          <input
            type="date"
            value={dateTo}
            min={dateFrom || undefined}
            onChange={(e) => setDateTo(e.target.value)}
            className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer h-9"
          />
        </div>

        {/* Reset button */}
        {(dateFrom || dateTo || statusFilter !== "All" || assignedFilter !== "all" || q) && (
          <button
            onClick={() => {
              setDateFrom("");
              setDateTo("");
              setStatusFilter("All");
              setAssignedFilter("all");
              setQ("");
            }}
            className="inline-flex items-center gap-1 rounded-full bg-primary/10 border border-primary/30 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/20 transition-colors cursor-pointer"
          >
            Reset Filters
            <X className="h-3 w-3 ml-0.5" />
          </button>
        )}
      </div>

      {canBulkSelect && (
        <BulkSelectionBar
          selectedCount={selection.selectedCount}
          selectionMode={selection.selectionMode}
          visibleIds={assignableVisibleIds}
          allFilteredIds={assignableFilteredIds}
          selectedVisibleCount={selection.countSelectedIn(assignableFilteredIds)}
          isAllPageSelected={selection.isAllSelected(assignableVisibleIds)}
          entitySingular="invoice"
          entityPlural="invoices"
          onTogglePage={() => selection.toggleAll(assignableVisibleIds)}
          onSelectAllFiltered={() => selection.selectAll(assignableFilteredIds)}
          onClearSelection={() => selection.deselectAll()}
          onKeepVisibleOnly={() =>
            selection.replaceSelection(
              selection.selectedIds.filter((id) => assignableFilteredIds.includes(id)),
            )
          }
          actions={
            <>
              {canAssignInvoices && (
                <Button
                  type="button"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => setBulkAssignOpen(true)}
                >
                  <Users className="mr-1.5 h-3.5 w-3.5" />
                  Assign / Reassign
                </Button>
              )}
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="h-8 text-xs"
                onClick={() => setBulkDeleteOpen(true)}
              >
                <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                Delete
              </Button>
            </>
          }
        />
      )}

      <BulkAssignDialog
        open={bulkAssignOpen}
        onOpenChange={setBulkAssignOpen}
        entityType="invoice"
        selectedIds={selection.selectedIds}
        extraWarning="Only CRM ownership (Assigned To) is updated; invoice totals, line items, and payments remain untouched. Cancelled invoices are excluded."
        onSuccess={() => selection.deselectAll()}
      />
      <BulkDeleteDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        entityType="invoice"
        selectedIds={selection.selectedIds}
        extraWarning="Only Draft invoices can be deleted. Issued, Sent, Paid, Overdue, and Cancelled invoices are protected and will be skipped."
        onSuccess={() => selection.deselectAll()}
      />

      <DataState query={invoicesQuery} loadingLabel="Loading invoices…">
        {(invoices) => {
          if (filteredInvoices.length === 0) {
            return (
              <EmptyState
                icon={FileText}
                title="No invoices match this view"
                description={
                  invoices.length === 0
                    ? "Create your first invoice to start tracking revenue."
                    : "Try adjusting or resetting your search and date filters."
                }
                action={
                  canCreate && invoices.length === 0 ? (
                    <Button asChild>
                      <Link to="/app/finance/invoices/new">Create Invoice</Link>
                    </Button>
                  ) : undefined
                }
              />
            );
          }

          return (
            <SectionCard bodyClassName="p-0">
              <DisplayRecordsHeader
                totalCount={pagination.totalCount}
                startItem={pagination.startItem}
                endItem={pagination.endItem}
                pageSize={pagination.pageSize}
                pageSizeOptions={pagination.pageSizeOptions}
                onPageSizeChange={pagination.handlePageSizeChange}
                entitySingular="invoice"
                entityPlural="invoices"
                leftExtra={
                  canBulkSelect && assignableVisibleIds.length > 0 ? (
                    <SelectModeToggle
                      active={selection.selectionMode || selection.selectedCount > 0}
                      onToggle={() => {
                        if (selection.selectedCount > 0 || selection.selectionMode) {
                          selection.deselectAll();
                        } else {
                          selection.toggleSelectionMode();
                        }
                      }}
                    />
                  ) : null
                }
                rightExtra={
                  <span className="font-medium text-foreground">
                    Total:{" "}
                    <strong className="text-primary font-mono">
                      {formatMoney(totalFilteredAmount, (workspace.currency ?? "INR") as any)}
                    </strong>
                  </span>
                }
              />
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground text-xs uppercase tracking-wider">
                      <th
                        className={
                          "pr-4 py-3 transition-all " +
                          (selection.showCheckboxes ? "pl-10" : "pl-4")
                        }
                      >
                        Invoice #
                      </th>
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3">Issue Date</th>
                      <th className="px-4 py-3">Due Date</th>
                      <th className="px-4 py-3 text-right">Total</th>
                      <th className="px-4 py-3">Assigned To</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {pagination.paginatedItems.map((inv) => {
                      const isOverdue =
                        inv.due_date &&
                        new Date(inv.due_date).getTime() < Date.now() &&
                        inv.status !== "Paid" &&
                        inv.status !== "Cancelled" &&
                        inv.status !== "Draft";

                      const displayStatus = isOverdue ? "Overdue" : inv.status;
                      const isCancelled = inv.status === "Cancelled";
                      const checked = selection.isSelected(inv.id);

                      return (
                        <tr
                          key={inv.id}
                          className={
                            "hover:bg-muted/40 transition-colors " +
                            (checked ? "bg-primary/5" : "")
                          }
                        >
                          <td className="p-0 font-mono font-medium text-foreground">
                            <div
                              className={
                                "relative flex items-center py-3.5 pr-4 transition-all " +
                                (selection.showCheckboxes ? "pl-10" : "pl-4")
                              }
                            >
                              {canBulkSelect && !isCancelled && selection.showCheckboxes && (
                                <div
                                  className="absolute left-3.5 top-1/2 -translate-y-1/2 z-10"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <Checkbox
                                    checked={checked}
                                    onCheckedChange={() => selection.toggleItem(inv.id)}
                                    aria-label={`Select invoice ${inv.invoice_number}`}
                                  />
                                </div>
                              )}
                              <div>
                                <Link
                                  to="/app/finance/invoices/$invoiceId"
                                  params={{ invoiceId: inv.id }}
                                  className="text-primary hover:underline"
                                >
                                  {inv.invoice_number}
                                </Link>
                                <span className="block text-[11px] text-muted-foreground font-sans">
                                  {inv.invoice_type || "Tax Invoice"}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5 font-medium text-foreground">
                            {inv.customer_name || "Direct Customer"}
                          </td>
                          <td className="px-4 py-3.5 text-muted-foreground">
                            {formatDate(inv.issue_date)}
                          </td>
                          <td className="px-4 py-3.5">
                            <span
                              className={
                                isOverdue ? "text-destructive font-medium" : "text-muted-foreground"
                              }
                            >
                              {inv.due_date ? formatDate(inv.due_date) : "—"}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-right font-semibold font-mono text-foreground">
                            {formatMoney(inv.total, (inv.currency ?? "INR") as any)}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-muted-foreground">
                            {inv.assignee_name || "—"}
                          </td>
                          <td className="px-4 py-3.5">
                            <StatusBadge
                              label={displayStatus}
                              tone={
                                displayStatus === "Paid"
                                  ? "success"
                                  : displayStatus === "Overdue" || displayStatus === "Cancelled"
                                    ? "danger"
                                    : displayStatus === "Partially Paid"
                                      ? "warning"
                                      : "neutral"
                              }
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <PaginationFooter
                page={pagination.page}
                totalPages={pagination.totalPages}
                totalCount={pagination.totalCount}
                startItem={pagination.startItem}
                endItem={pagination.endItem}
                onPageChange={pagination.setPage}
              />
            </SectionCard>
          );
        }}
      </DataState>
    </div>
  );
}
