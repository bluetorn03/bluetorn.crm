import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Edit, MoreVertical, Plus, Search, Trash2, Users, UserCheck, Upload, Download, X } from "lucide-react";
import { PageHeader } from "@/components/common/PageHeader";
import { EmptyState } from "@/components/common/EmptyState";
import { StatusBadge } from "@/components/common/StatusBadge";
import { SectionCard } from "@/components/common/SectionCard";
import { DataState } from "@/components/common/DataState";
import {
  DisplayRecordsHeader,
  PaginationFooter,
} from "@/components/common/DisplayRecordsBar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { listCustomers, listMembers, customerTypes, qk, type Customer } from "@/lib/crm-api";
import { useSession } from "@/hooks/use-session";
import { useBulkSelection } from "@/hooks/use-bulk-selection";
import { useDisplayPagination } from "@/hooks/use-display-pagination";
import { relativeTime, parseDbUtcTimestamp } from "@/lib/format";
import { AddCustomerDialog } from "@/components/crm/AddCustomerDialog";
import { EditCustomerDialog } from "@/components/crm/EditCustomerDialog";
import { DeleteCustomerDialog } from "@/components/crm/DeleteCustomerDialog";
import { AssignCustomerDialog } from "@/components/crm/AssignCustomerDialog";
import { BulkSelectionBar, SelectModeToggle } from "@/components/crm/BulkSelectionBar";
import { BulkAssignDialog } from "@/components/crm/BulkAssignDialog";
import { BulkDeleteDialog } from "@/components/crm/BulkDeleteDialog";
import {
  BulkImportExportDialog,
  exportContactsToCsv,
} from "@/components/crm/BulkImportExportDialog";
import { toast } from "sonner";

export const Route = createFileRoute("/app/customers/")({
  head: () => ({
    meta: [
      { title: "Customers · BLUETORN CRM" },
      {
        name: "description",
        content: "Every customer, their activity, and who owns the relationship.",
      },
      { property: "og:title", content: "Customers · BLUETORN CRM" },
      { property: "og:description", content: "Every customer and relationship in one place." },
    ],
  }),
  component: CustomersPage,
});

const views = ["All", "Active", "Prospect", "Archived"] as const;

function CustomersPage() {
  const { workspace, role, dbRole, can, isViewingAs } = useSession();
  const canFilterAssignee = can("view.allRecords");

  const canAssign =
    !isViewingAs &&
    (role === "Owner" ||
      role === "Manager" ||
      role === "Super Admin" ||
      dbRole === "owner" ||
      dbRole === "manager" ||
      dbRole === "super_admin");
  const canBulkSelect = !isViewingAs;

  const [view, setView] = useState<(typeof views)[number]>("All");
  const [customerType, setCustomerType] = useState<string>("All");
  const [assignedFilter, setAssignedFilter] = useState("all");
  const [q, setQ] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [assigningCustomer, setAssigningCustomer] = useState<Customer | null>(null);
  const [bulkAssignOpen, setBulkAssignOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [deletingCustomer, setDeletingCustomer] = useState<Customer | null>(null);

  const selection = useBulkSelection();

  const customersQuery = useQuery({
    queryKey: qk.customers(workspace.id),
    queryFn: () => listCustomers(workspace.id),
    enabled: !!workspace.id,
  });

  const membersQuery = useQuery({
    queryKey: qk.members(workspace.id),
    queryFn: () => listMembers(workspace.id),
    enabled: !!workspace.id,
    staleTime: 5 * 60 * 1000,
  });
  const members = membersQuery.data ?? [];
  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m.full_name])), [members]);

  const filteredCustomers = useMemo(() => {
    const list = customersQuery.data ?? [];
    return list.filter((c) => {
      if (view !== "All" && c.status !== view) return false;
      if (customerType !== "All" && c.type !== customerType) return false;
      if (canFilterAssignee && assignedFilter !== "all") {
        if (assignedFilter === "unassigned" && c.assigned_to) return false;
        if (assignedFilter !== "unassigned" && c.assigned_to !== assignedFilter) return false;
      }
      if (q) {
        const qLower = q.toLowerCase();
        const matchesName = c.name.toLowerCase().includes(qLower);
        const matchesPhone = (c.phone ?? "").includes(q);
        const matchesEmail = (c.email ?? "").toLowerCase().includes(qLower);
        if (!matchesName && !matchesPhone && !matchesEmail) return false;
      }
      if (dateFrom || dateTo) {
        const ts = parseDbUtcTimestamp(c.created_at);
        if (!ts) return false;
        const dateStr = ts.toISOString().slice(0, 10);
        if (dateFrom && dateStr < dateFrom) return false;
        if (dateTo && dateStr > dateTo) return false;
      }
      return true;
    });
  }, [
    customersQuery.data,
    view,
    customerType,
    canFilterAssignee,
    assignedFilter,
    q,
    dateFrom,
    dateTo,
  ]);

  const pagination = useDisplayPagination(filteredCustomers, 10);
  const visibleCustomerIds = useMemo(
    () => pagination.paginatedItems.map((c) => c.id),
    [pagination.paginatedItems],
  );
  const allFilteredCustomerIds = useMemo(
    () => filteredCustomers.map((c) => c.id),
    [filteredCustomers],
  );

  const handleExportCsv = () => {
    const list = customersQuery.data || [];
    if (list.length === 0) {
      toast.error("No customers available to export.");
      return;
    }

    if (filteredCustomers.length === 0) {
      toast.error("No customers match the current filters.");
      return;
    }

    const headers = [
      "ID",
      "Name",
      "Phone",
      "Email",
      "Type",
      "Status",
      "City",
      "Deal Value",
      "Assigned To",
      "Created At",
    ];

    const rows = filteredCustomers.map((c) => [
      c.id,
      c.name,
      c.phone || "",
      c.email || "",
      c.type || "",
      c.status || "",
      c.city || "",
      c.value || 0,
      memberMap.get(c.assigned_to || "") || "Unassigned",
      c.created_at || "",
    ]);

    exportContactsToCsv({
      filename: `customers_${workspace.code.toLowerCase()}_${new Date().toISOString().slice(0, 10)}`,
      headers,
      rows,
    });
    toast.success(`Exported ${filteredCustomers.length} customers to CSV.`);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customers"
        description="Relationships, not records."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              title="Export customers to CSV spreadsheet"
            >
              <Download className="mr-1.5 h-4 w-4" /> Export CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setImportOpen(true)}
              title="Bulk import customers from CSV / Excel"
            >
              <Upload className="mr-1.5 h-4 w-4" /> Import CSV
            </Button>
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" /> Add Customer
            </Button>
          </>
        }
      />

      <AddCustomerDialog open={addOpen} onOpenChange={setAddOpen} />
      <BulkImportExportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        workspaceId={workspace.id}
        entityType="customer"
      />
      <AssignCustomerDialog
        open={!!assigningCustomer}
        onOpenChange={(open) => !open && setAssigningCustomer(null)}
        customer={assigningCustomer}
      />
      {editingCustomer && (
        <EditCustomerDialog
          open={!!editingCustomer}
          onOpenChange={(open) => !open && setEditingCustomer(null)}
          customer={editingCustomer}
        />
      )}
      {deletingCustomer && (
        <DeleteCustomerDialog
          open={!!deletingCustomer}
          onOpenChange={(open) => !open && setDeletingCustomer(null)}
          customer={deletingCustomer}
        />
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="text-muted-foreground absolute top-2.5 left-3 h-4 w-4" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, phone or email"
            className="pl-9"
          />
        </div>
        <div className="border-border bg-card flex gap-1 rounded-lg border p-1">
          {views.map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={
                "rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer " +
                (view === v
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground")
              }
            >
              {v}
            </button>
          ))}
        </div>

        {/* Customer Type Filter */}
        <select
          value={customerType}
          onChange={(e) => setCustomerType(e.target.value)}
          className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer h-9"
        >
          <option value="All">All Types</option>
          {customerTypes.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>

        {/* Assignee Filter */}
        {canFilterAssignee && (
          <select
            value={assignedFilter}
            onChange={(e) => setAssignedFilter(e.target.value)}
            className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer h-9"
          >
            <option value="all">All Owners</option>
            <option value="unassigned">Unassigned</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.full_name}
              </option>
            ))}
          </select>
        )}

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

        {/* Reset / Clear active filter chip */}
        {(dateFrom ||
          dateTo ||
          customerType !== "All" ||
          view !== "All" ||
          (canFilterAssignee && assignedFilter !== "all") ||
          q) && (
          <button
            onClick={() => {
              setDateFrom("");
              setDateTo("");
              setCustomerType("All");
              setAssignedFilter("all");
              setView("All");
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
          visibleIds={visibleCustomerIds}
          allFilteredIds={allFilteredCustomerIds}
          selectedVisibleCount={selection.countSelectedIn(allFilteredCustomerIds)}
          isAllPageSelected={selection.isAllSelected(visibleCustomerIds)}
          entitySingular="customer"
          entityPlural="customers"
          onTogglePage={() => selection.toggleAll(visibleCustomerIds)}
          onSelectAllFiltered={() => selection.selectAll(allFilteredCustomerIds)}
          onClearSelection={() => selection.deselectAll()}
          onKeepVisibleOnly={() =>
            selection.replaceSelection(
              selection.selectedIds.filter((id) => allFilteredCustomerIds.includes(id)),
            )
          }
          actions={
            <>
              {canAssign && (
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
        entityType="customer"
        selectedIds={selection.selectedIds}
        onSuccess={() => selection.deselectAll()}
      />
      <BulkDeleteDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        entityType="customer"
        selectedIds={selection.selectedIds}
        onSuccess={() => selection.deselectAll()}
      />

      <DataState query={customersQuery} loadingLabel="Loading customers…">
        {() => {
          if (filteredCustomers.length === 0) {
            return (
              <EmptyState
                icon={Users}
                title="No customers match this view"
                description="Try clearing the search, or add your first customer to start building the relationship timeline."
                action={<Button onClick={() => setAddOpen(true)}>Add Customer</Button>}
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
                entitySingular="customer"
                entityPlural="customers"
                leftExtra={
                  canBulkSelect ? (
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
              />
              <ul className="divide-border divide-y">
                {pagination.paginatedItems.map((c) => {
                  const checked = selection.isSelected(c.id);
                  return (
                    <li
                      key={c.id}
                      className={
                        "hover:bg-accent/40 transition-colors " +
                        (checked ? "bg-primary/5" : "")
                      }
                    >
                      <div className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
                        {canBulkSelect && selection.showCheckboxes && (
                          <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
                            <Checkbox
                              checked={checked}
                              onCheckedChange={() => selection.toggleItem(c.id)}
                              aria-label={`Select customer ${c.name}`}
                            />
                          </div>
                        )}
                        <Link
                          to="/app/customers/$customerId"
                          params={{ customerId: c.id }}
                          className="min-w-0 flex-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium hover:text-primary transition-colors">
                              {c.name}
                            </p>
                            <p className="text-muted-foreground truncate text-xs">
                              {c.phone ?? "—"} · {c.type} · {c.city ?? "—"}
                            </p>
                          </div>
                          <p className="text-muted-foreground hidden truncate text-xs sm:block">
                            {c.assigned_to
                              ? memberMap.get(c.assigned_to) || "Assigned"
                              : "Unassigned"}
                          </p>
                          <p className="text-muted-foreground hidden truncate text-xs sm:block">
                            {relativeTime(c.updated_at)}
                          </p>
                          <StatusBadge label={c.status} />
                        </Link>

                        <div className="shrink-0 ml-2">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-muted-foreground"
                              >
                                <MoreVertical className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem asChild>
                                <Link to="/app/customers/$customerId" params={{ customerId: c.id }}>
                                  View Customer
                                </Link>
                              </DropdownMenuItem>
                              {canAssign && (
                                <DropdownMenuItem onClick={() => setAssigningCustomer(c)}>
                                  <UserCheck className="mr-2 h-4 w-4" />{" "}
                                  {c.assigned_to ? "Reassign Customer" : "Assign Customer"}
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuItem onClick={() => setEditingCustomer(c)}>
                                <Edit className="mr-2 h-4 w-4" /> Edit Details
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-destructive focus:bg-destructive/10 focus:text-destructive"
                                onClick={() => setDeletingCustomer(c)}
                              >
                                <Trash2 className="mr-2 h-4 w-4" /> Delete Customer
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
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
