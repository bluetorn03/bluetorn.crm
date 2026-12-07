import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarClock,
  ChevronRight,
  Edit,
  MoreVertical,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  Zap,
  Upload,
  Download,
  X,
} from "lucide-react";
import { parseDbUtcTimestamp } from "@/lib/format";
import { PageHeader } from "@/components/common/PageHeader";
import { SectionCard } from "@/components/common/SectionCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState } from "@/components/common/EmptyState";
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
import {
  listLeads,
  listMembers,
  leadStatuses,
  qk,
  type Lead,
} from "@/lib/crm-api";
import { useSession } from "@/hooks/use-session";
import { useBulkSelection } from "@/hooks/use-bulk-selection";
import { useDisplayPagination } from "@/hooks/use-display-pagination";
import { formatDateTime, formatMoney } from "@/lib/format";
import { AddLeadDialog } from "@/components/crm/AddLeadDialog";
import { EditLeadDialog } from "@/components/crm/EditLeadDialog";
import { ScheduleFollowUpDialog } from "@/components/crm/ScheduleFollowUpDialog";
import { DeleteLeadDialog } from "@/components/crm/DeleteLeadDialog";
import { AssignLeadDialog } from "@/components/crm/AssignLeadDialog";
import { BulkSelectionBar, SelectModeToggle } from "@/components/crm/BulkSelectionBar";
import { BulkAssignDialog } from "@/components/crm/BulkAssignDialog";
import { BulkDeleteDialog } from "@/components/crm/BulkDeleteDialog";
import {
  BulkImportExportDialog,
  exportContactsToCsv,
} from "@/components/crm/BulkImportExportDialog";
import { toast } from "sonner";

export const Route = createFileRoute("/app/leads/")({
  head: () => ({
    meta: [
      { title: "Leads · BLUETORN CRM" },
      {
        name: "description",
        content: "Every lead with source, campaign, owner and next follow-up.",
      },
      { property: "og:title", content: "Leads · BLUETORN CRM" },
      { property: "og:description", content: "Track leads from ads, WhatsApp and your website." },
    ],
  }),
  component: LeadsPage,
});

function LeadsPage() {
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

  const [status, setStatus] = useState<string>("All");
  const [q, setQ] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [activeSourceKey, setActiveSourceKey] = useState<string | null>(null);
  const [activeSourceName, setActiveSourceName] = useState<string | null>(null);
  // Date range filter: from / to as YYYY-MM-DD strings (empty = no filter)
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [assignedFilter, setAssignedFilter] = useState("all");

  // Active dialog states
  const [assigningLead, setAssigningLead] = useState<Lead | null>(null);
  const [bulkAssignOpen, setBulkAssignOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<Lead | null>(null);
  const [followUpLead, setFollowUpLead] = useState<Lead | null>(null);
  const [deletingLead, setDeletingLead] = useState<Lead | null>(null);

  const selection = useBulkSelection();

  const leadsQuery = useQuery({
    queryKey: qk.leads(workspace.id),
    queryFn: () => listLeads(workspace.id),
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

  const getLeadSourceStableKey = (lead: Lead): string => {
    if (lead.source_stable_key) return lead.source_stable_key;
    const s = (lead.source || "").toLowerCase();
    if (s.includes("meta") || s.includes("facebook")) return "meta_ads";
    if (s.includes("google")) return "google_ads";
    if (s.includes("website")) return "website_forms";
    if (s.includes("landing")) return "landing_pages";
    if (s.includes("whatsapp")) return "whatsapp";
    if (s.includes("instagram")) return "instagram_ads";
    return s;
  };

  const filteredLeads = useMemo(() => {
    const list = leadsQuery.data ?? [];
    return list.filter((l) => {
      if (status !== "All" && l.status !== status) return false;
      if (!l.name.toLowerCase().includes(q.toLowerCase())) return false;
      if (activeSourceKey && getLeadSourceStableKey(l) !== activeSourceKey) return false;
      if (canFilterAssignee && assignedFilter !== "all") {
        if (assignedFilter === "unassigned" && l.assigned_to) return false;
        if (assignedFilter !== "unassigned" && l.assigned_to !== assignedFilter) return false;
      }
      if (dateFrom || dateTo) {
        const ts = parseDbUtcTimestamp(l.received_at || l.created_at);
        if (!ts) return false;
        const dateStr = ts.toISOString().slice(0, 10);
        if (dateFrom && dateStr < dateFrom) return false;
        if (dateTo && dateStr > dateTo) return false;
      }
      return true;
    });
  }, [
    leadsQuery.data,
    status,
    q,
    activeSourceKey,
    canFilterAssignee,
    assignedFilter,
    dateFrom,
    dateTo,
  ]);

  const pagination = useDisplayPagination(filteredLeads, 10);
  const visibleLeadIds = useMemo(
    () => pagination.paginatedItems.map((l) => l.id),
    [pagination.paginatedItems],
  );
  const allFilteredLeadIds = useMemo(() => filteredLeads.map((l) => l.id), [filteredLeads]);

  const handleExportCsv = () => {
    const list = leadsQuery.data || [];
    if (list.length === 0) {
      toast.error("No leads available to export.");
      return;
    }

    const headers = [
      "ID",
      "Name",
      "Phone",
      "Email",
      "Source",
      "Status",
      "Budget",
      "Requirement",
      "Score",
      "Assigned To",
      "Next Follow Up",
      "Created At",
    ];

    const rows = filteredLeads.map((l) => [
      l.id,
      l.name,
      l.phone || "",
      l.email || "",
      l.source || "",
      l.status || "",
      l.budget || 0,
      l.requirement || "",
      l.score || 0,
      memberMap.get(l.assigned_to || "") || "Unassigned",
      l.next_follow_up || "",
      l.created_at || "",
    ]);

    exportContactsToCsv({
      filename: `leads_${workspace.code.toLowerCase()}_${new Date().toISOString().slice(0, 10)}`,
      headers,
      rows,
    });
    toast.success(`Exported ${filteredLeads.length} leads to CSV.`);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Leads"
        description="Captured automatically from ads, forms and WhatsApp."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              title="Export leads to CSV spreadsheet"
            >
              <Download className="mr-1.5 h-4 w-4" /> Export CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setImportOpen(true)}
              title="Bulk import leads from CSV / Excel"
            >
              <Upload className="mr-1.5 h-4 w-4" /> Import CSV
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/app/leads/pipeline">Pipeline View</Link>
            </Button>
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" /> Add Lead
            </Button>
          </>
        }
      />

      <AddLeadDialog open={addOpen} onOpenChange={setAddOpen} />
      <BulkImportExportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        workspaceId={workspace.id}
        entityType="lead"
      />

      {/* Automation Cards — clickable source filters backed by stable source identity */}
      <SectionCard title="Automatic lead capture" description="Live sources feeding this workspace">
        {(() => {
          const allLeads = leadsQuery.data ?? [];

          const cards = [
            {
              stableKey: "meta_ads",
              name: "Meta Ads",
              campaign: "Facebook & Meta campaigns",
            },
            {
              stableKey: "google_ads",
              name: "Google Ads",
              campaign: "Search & Display ads",
            },
            {
              stableKey: "website_forms",
              name: "Website forms",
              campaign: "Contact & enquiry forms",
            },
            {
              stableKey: "landing_pages",
              name: "Landing pages",
              campaign: "Campaign landing pages",
            },
            {
              stableKey: "whatsapp",
              name: "WhatsApp",
              campaign: "Click-to-chat & API",
            },
            {
              stableKey: "instagram_ads",
              name: "Instagram Ads",
              campaign: "Reels & Story ads",
            },
          ];

          return (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {cards.map((c) => {
                const count = allLeads.filter(
                  (l) => getLeadSourceStableKey(l) === c.stableKey,
                ).length;
                const isActive = activeSourceKey === c.stableKey;

                return (
                  <button
                    key={c.stableKey}
                    type="button"
                    onClick={() => {
                      if (isActive) {
                        setActiveSourceKey(null);
                        setActiveSourceName(null);
                      } else {
                        setActiveSourceKey(c.stableKey);
                        setActiveSourceName(c.name);
                      }
                    }}
                    className={
                      "flex items-center gap-3 rounded-lg border p-3 text-left transition-all cursor-pointer " +
                      (isActive
                        ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                        : "border-border bg-background hover:border-primary/40 hover:bg-accent/40")
                    }
                  >
                    <span
                      className={
                        "grid h-8 w-8 shrink-0 place-items-center rounded-lg " +
                        (isActive
                          ? "bg-primary text-primary-foreground"
                          : "bg-accent text-accent-foreground")
                      }
                    >
                      <Zap className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{c.name}</p>
                      <p className="text-muted-foreground truncate text-xs">{c.campaign}</p>
                    </div>
                    <span
                      className={
                        "ml-auto shrink-0 text-xs font-semibold " +
                        (isActive ? "text-primary" : "text-muted-foreground")
                      }
                    >
                      {count} lead{count === 1 ? "" : "s"}
                    </span>
                  </button>
                );
              })}
            </div>
          );
        })()}
      </SectionCard>

      {/* Filter and Search Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="text-muted-foreground absolute top-2.5 left-3 h-4 w-4" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search leads by name..."
            className="pl-9 h-9 text-xs"
          />
        </div>

        {/* Status Filter */}
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer h-9"
        >
          <option value="All">All Statuses</option>
          {leadStatuses.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        {/* Assignee Filter - Visible only to users with view.allRecords permission (Owner/Admin or authorized roles) */}
        {canFilterAssignee && (
          <select
            value={assignedFilter}
            onChange={(e) => setAssignedFilter(e.target.value)}
            className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer h-9"
          >
            <option value="all">All Owners</option>
            <option value="unassigned">Unassigned</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>{m.full_name}</option>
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
              // Clamp: if dateTo is before new dateFrom, clear dateTo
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

        {/* Active source filter indicator */}
        {activeSourceName && (
          <button
            onClick={() => {
              setActiveSourceKey(null);
              setActiveSourceName(null);
            }}
            className="inline-flex items-center gap-1 rounded-full bg-primary/10 border border-primary/30 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/20 transition-colors cursor-pointer h-9"
          >
            Source: {activeSourceName}
            <X className="h-3 w-3 ml-0.5" />
          </button>
        )}

        {/* Reset button */}
        {(dateFrom || dateTo || (canFilterAssignee && assignedFilter !== "all") || status !== "All" || activeSourceName || q) && (
          <button
            onClick={() => {
              setDateFrom("");
              setDateTo("");
              setStatus("All");
              setAssignedFilter("all");
              setActiveSourceKey(null);
              setActiveSourceName(null);
              setQ("");
            }}
            className="inline-flex items-center gap-1 rounded-full bg-primary/10 border border-primary/30 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/20 transition-colors cursor-pointer"
          >
            Reset Filters
            <X className="h-3 w-3 ml-0.5" />
          </button>
        )}
      </div>

      {/* Bulk Multi-Select Action Bar */}
      {canBulkSelect && (
        <BulkSelectionBar
          selectedCount={selection.selectedCount}
          selectionMode={selection.selectionMode}
          visibleIds={visibleLeadIds}
          allFilteredIds={allFilteredLeadIds}
          selectedVisibleCount={selection.countSelectedIn(allFilteredLeadIds)}
          isAllPageSelected={selection.isAllSelected(visibleLeadIds)}
          entitySingular="lead"
          entityPlural="leads"
          onTogglePage={() => selection.toggleAll(visibleLeadIds)}
          onSelectAllFiltered={() => selection.selectAll(allFilteredLeadIds)}
          onClearSelection={() => selection.deselectAll()}
          onKeepVisibleOnly={() =>
            selection.replaceSelection(
              selection.selectedIds.filter((id) => allFilteredLeadIds.includes(id)),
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

      {/* Leads List */}
      <DataState query={leadsQuery} loadingLabel="Loading leads…">
        {() => {
          if (filteredLeads.length === 0) {
            return (
              <EmptyState
                icon={Sparkles}
                title="No leads in this view"
                description="Adjust the filters or add a lead manually."
                action={<Button onClick={() => setAddOpen(true)}>Add Lead</Button>}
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
                entitySingular="lead"
                entityPlural="leads"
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
                {pagination.paginatedItems.map((l) => {
                  const checked = selection.isSelected(l.id);
                  return (
                    <li
                      key={l.id}
                      className={
                        "hover:bg-accent/40 transition-colors " +
                        (checked ? "bg-primary/5" : "")
                      }
                    >
                      <div className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
                        {canBulkSelect && selection.showCheckboxes && (
                          <div
                            className="shrink-0 pt-0.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Checkbox
                              checked={checked}
                              onCheckedChange={() => selection.toggleItem(l.id)}
                              aria-label={`Select lead ${l.name}`}
                            />
                          </div>
                        )}
                        {/* Clickable main link */}
                        <Link
                          to="/app/leads/$leadId"
                          params={{ leadId: l.id }}
                          className="min-w-0 flex-1 block"
                        >
                          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold hover:text-primary transition-colors">
                                {l.name}
                              </p>
                              <p className="text-muted-foreground truncate text-xs mt-0.5">
                                {l.requirement || "No requirement specified"} ·{" "}
                                {formatMoney(
                                  l.budget,
                                  (l.currency ?? workspace.currency) as any,
                                  true,
                                )}
                              </p>
                              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                <StatusBadge label={l.source_option_name || l.source} tone="info" />
                                {l.campaign && <StatusBadge label={l.campaign} tone="neutral" />}
                                {l.external_id && (
                                  <StatusBadge label={l.external_id} tone="neutral" />
                                )}
                                {l.created_by && memberMap.get(l.created_by) && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:text-blue-300">
                                    By: {memberMap.get(l.created_by)}
                                  </span>
                                )}
                                <span className="inline-flex items-center gap-1 rounded-full bg-muted border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
                                  Assigned:{" "}
                                  {l.assigned_to
                                    ? memberMap.get(l.assigned_to) || "Assigned"
                                    : "Unassigned"}
                                </span>
                              </div>
                            </div>

                            <div className="shrink-0 text-right">
                              <StatusBadge label={l.status} />
                              <p className="text-muted-foreground mt-1.5 text-[11px]">
                                Score:{" "}
                                <span className="font-semibold text-foreground">{l.score}</span>
                              </p>
                              <p className="text-muted-foreground text-[11px] mt-0.5">
                                {l.next_follow_up
                                  ? `Follow-up: ${formatDateTime(l.next_follow_up)}`
                                  : `Received ${formatDateTime(l.received_at)}`}
                              </p>
                            </div>
                          </div>
                        </Link>

                        {/* Row Action Dropdown */}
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
                                <Link to="/app/leads/$leadId" params={{ leadId: l.id }}>
                                  <ChevronRight className="mr-2 h-4 w-4" /> View Details
                                </Link>
                              </DropdownMenuItem>
                              {canAssign && (
                                <DropdownMenuItem onClick={() => setAssigningLead(l)}>
                                  <UserCheck className="mr-2 h-4 w-4" />{" "}
                                  {l.assigned_to ? "Reassign Lead" : "Assign Lead"}
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuItem onClick={() => setEditingLead(l)}>
                                <Edit className="mr-2 h-4 w-4" /> Edit Lead
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setFollowUpLead(l)}>
                                <CalendarClock className="mr-2 h-4 w-4" /> Schedule Follow-Up
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onClick={() => setDeletingLead(l)}
                              >
                                <Trash2 className="mr-2 h-4 w-4" /> Delete Lead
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

      {/* Row Action Dialogs */}
      <BulkAssignDialog
        open={bulkAssignOpen}
        onOpenChange={setBulkAssignOpen}
        entityType="lead"
        selectedIds={selection.selectedIds}
        onSuccess={() => selection.deselectAll()}
      />
      <BulkDeleteDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        entityType="lead"
        selectedIds={selection.selectedIds}
        onSuccess={() => selection.deselectAll()}
      />
      {assigningLead && (
        <AssignLeadDialog
          open={!!assigningLead}
          onOpenChange={(open) => !open && setAssigningLead(null)}
          lead={assigningLead}
        />
      )}

      {editingLead && (
        <EditLeadDialog
          open={!!editingLead}
          onOpenChange={(open) => !open && setEditingLead(null)}
          lead={editingLead}
        />
      )}

      {followUpLead && (
        <ScheduleFollowUpDialog
          open={!!followUpLead}
          onOpenChange={(open) => !open && setFollowUpLead(null)}
          lead={followUpLead}
        />
      )}

      {deletingLead && (
        <DeleteLeadDialog
          open={!!deletingLead}
          onOpenChange={(open) => !open && setDeletingLead(null)}
          lead={deletingLead}
        />
      )}
    </div>
  );
}
