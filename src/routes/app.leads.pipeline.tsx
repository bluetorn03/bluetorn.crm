import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CalendarClock, ChevronRight, ListFilter, Plus, Search, Sparkles, X } from "lucide-react";
import { PageHeader } from "@/components/common/PageHeader";
import { SectionCard } from "@/components/common/SectionCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { DataState } from "@/components/common/DataState";
import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { listLeads, listMembers, updateLead, logLeadActivity, leadStatuses, qk, type Lead } from "@/lib/crm-api";
import { useSession } from "@/hooks/use-session";
import { formatDateTime, formatMoney, parseDbUtcTimestamp } from "@/lib/format";
import { AddLeadDialog } from "@/components/crm/AddLeadDialog";
import { toast } from "sonner";

export const Route = createFileRoute("/app/leads/pipeline")({
  head: () => ({
    meta: [
      { title: "Pipeline · BLUETORN CRM" },
      { name: "description", content: "Kanban pipeline view of your active deals." },
      { property: "og:title", content: "Pipeline · BLUETORN CRM" },
      { property: "og:description", content: "Kanban pipeline view of your active deals." },
    ],
  }),
  component: PipelinePage,
});

const pipelineStages = leadStatuses.filter((s) => s !== "Lost");

function PipelinePage() {
  const { workspace, user, can } = useSession();
  const canFilterAssignee = can("view.allRecords");
  const queryClient = useQueryClient();
  const [addOpen, setAddOpen] = useState(false);
  const [draggedLead, setDraggedLead] = useState<{ id: string; currentStage: string } | null>(null);
  const [dragOverStage, setDragOverStage] = useState<string | null>(null);

  // Live filter states
  const [q, setQ] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [assignedFilter, setAssignedFilter] = useState("all");

  const leadsQuery = useQuery({
    queryKey: qk.leads(workspace.id),
    queryFn: () => listLeads(workspace.id),
    enabled: !!workspace.id,
  });

  const membersQuery = useQuery({
    queryKey: qk.members(workspace.id),
    queryFn: () => listMembers(workspace.id),
    enabled: !!workspace.id && canFilterAssignee,
    staleTime: 5 * 60 * 1000,
  });
  const members = membersQuery.data ?? [];

  const filterLead = (l: Lead) => {
    if (q) {
      const qLower = q.toLowerCase();
      const matchesName = l.name.toLowerCase().includes(qLower);
      const matchesReq = (l.requirement || "").toLowerCase().includes(qLower);
      const matchesSource = (l.source || "").toLowerCase().includes(qLower);
      if (!matchesName && !matchesReq && !matchesSource) return false;
    }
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
  };

  const moveStageMutation = useMutation({
    mutationFn: async ({
      leadId,
      currentStage,
      newStage,
    }: {
      leadId: string;
      currentStage: string;
      newStage: string;
    }) => {
      await updateLead(leadId, { status: newStage });
      await logLeadActivity({
        workspace_id: workspace.id,
        lead_id: leadId,
        type: "Status Change",
        note: `Pipeline stage moved from ${currentStage} to ${newStage}`,
        actor_id: user.id,
        actor_label: user.name,
      }).catch((err) => console.warn("Activity log error", err));
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: qk.leads(workspace.id) });
      queryClient.invalidateQueries({ queryKey: qk.lead(vars.leadId) });
      toast.success(`Moved deal to "${vars.newStage}"`);
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to move stage.");
    },
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Pipeline"
        description="Active deals organized across sales progression stages."
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link to="/app/leads">
                <ListFilter className="mr-1.5 h-4 w-4" /> List View
              </Link>
            </Button>
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" /> Add Lead
            </Button>
          </>
        }
      />

      <AddLeadDialog open={addOpen} onOpenChange={setAddOpen} />

      {/* Pipeline Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="text-muted-foreground absolute top-2.5 left-3 h-4 w-4" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search deals by name, requirement..."
            className="pl-9 h-9 text-xs"
          />
        </div>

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
        {(dateFrom || dateTo || (canFilterAssignee && assignedFilter !== "all") || q) && (
          <button
            onClick={() => {
              setDateFrom("");
              setDateTo("");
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

      <DataState query={leadsQuery} loadingLabel="Loading pipeline deals…">
        {(leads) => {
          const filteredLeads = leads.filter(filterLead);
          const columns = pipelineStages.map((stage) => ({
            stage,
            items: filteredLeads.filter((l) => l.status === stage),
          }));

          return (
            <div className="space-y-3">
              <div className="text-xs text-muted-foreground px-1">
                Showing <strong className="text-foreground">{filteredLeads.length}</strong> deal{filteredLeads.length === 1 ? "" : "s"}
              </div>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
              {columns.map((col) => {
                const totalValue = col.items.reduce(
                  (sum, item) => sum + (Number(item.budget) || 0),
                  0,
                );
                const isDragOver = dragOverStage === col.stage;
                return (
                  <div
                    key={col.stage}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      if (dragOverStage !== col.stage) setDragOverStage(col.stage);
                    }}
                    onDragLeave={(e) => {
                      // Only reset if leaving the column boundary
                      if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                        setDragOverStage(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOverStage(null);
                      if (draggedLead && draggedLead.currentStage !== col.stage) {
                        moveStageMutation.mutate({
                          leadId: draggedLead.id,
                          currentStage: draggedLead.currentStage,
                          newStage: col.stage,
                        });
                      }
                    }}
                    className={`rounded-xl transition-all duration-200 ${
                      isDragOver
                        ? "ring-2 ring-primary ring-offset-2 scale-[1.01]"
                        : ""
                    }`}
                  >
                    <SectionCard
                      title={col.stage}
                      description={`${col.items.length} deals · ${formatMoney(totalValue, (workspace.currency ?? "INR") as any, true)}`}
                      bodyClassName={`p-2 space-y-2 min-h-[420px] transition-colors rounded-b-xl ${
                        isDragOver ? "bg-primary/10 border-dashed border-primary" : "bg-muted/20"
                      }`}
                    >
                      {col.items.length === 0 ? (
                        <div className="p-4 text-center">
                          <EmptyState
                            icon={Sparkles}
                            title="Empty"
                            description="No deals in this stage. Drag leads here."
                          />
                        </div>
                      ) : (
                        <ul className="space-y-2">
                          {col.items.map((l) => {
                            const isBeingDragged = draggedLead?.id === l.id;
                            return (
                              <li
                                key={l.id}
                                draggable
                                onDragStart={(e) => {
                                  e.dataTransfer.setData("text/plain", l.id);
                                  setDraggedLead({ id: l.id, currentStage: l.status });
                                }}
                                onDragEnd={() => {
                                  setDraggedLead(null);
                                  setDragOverStage(null);
                                }}
                                className={`bg-card border-border rounded-lg border p-3 shadow-xs hover:border-primary/50 cursor-grab active:cursor-grabbing transition-all select-none ${
                                  isBeingDragged ? "opacity-40 scale-95 border-dashed border-primary" : "hover:-translate-y-0.5"
                                }`}
                              >
                                <Link
                                  to="/app/leads/$leadId"
                                  params={{ leadId: l.id }}
                                  className="block"
                                >
                              <div className="flex items-start justify-between gap-2">
                                <p className="font-semibold text-sm hover:text-primary transition-colors truncate">
                                  {l.name}
                                </p>
                                <span className="text-[11px] font-medium text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                                  Score: {l.score}
                                </span>
                              </div>

                              <p className="text-muted-foreground truncate text-xs mt-1">
                                {l.requirement || "No requirement"}
                              </p>

                              <div className="mt-2 flex items-center justify-between">
                                <p className="text-xs font-bold text-foreground">
                                  {formatMoney(
                                    l.budget,
                                    (l.currency ?? workspace.currency) as any,
                                    true,
                                  )}
                                </p>
                                <StatusBadge label={l.source} tone="neutral" />
                              </div>

                              {l.next_follow_up && (
                                <p className="text-[11px] text-primary mt-2 flex items-center gap-1">
                                  <CalendarClock className="h-3 w-3" />
                                  {formatDateTime(l.next_follow_up)}
                                </p>
                              )}
                            </Link>

                            {/* Quick Stage Move Dropdown */}
                            <div className="mt-2.5 pt-2 border-t border-border flex items-center justify-between">
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-6 px-2 text-[11px] text-muted-foreground hover:text-foreground"
                                  >
                                    Move stage <ChevronRight className="ml-1 h-3 w-3" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="start">
                                  {leadStatuses.map((targetStage) => (
                                    <DropdownMenuItem
                                      key={targetStage}
                                      disabled={targetStage === l.status}
                                      onClick={() =>
                                        moveStageMutation.mutate({
                                          leadId: l.id,
                                          currentStage: l.status,
                                          newStage: targetStage,
                                        })
                                      }
                                    >
                                      {targetStage}
                                    </DropdownMenuItem>
                                  ))}
                                </DropdownMenuContent>
                              </DropdownMenu>

                              <Button
                                asChild
                                variant="ghost"
                                size="sm"
                                className="h-6 px-2 text-[11px]"
                              >
                                <Link to="/app/leads/$leadId" params={{ leadId: l.id }}>
                                  Details
                                </Link>
                              </Button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </SectionCard>
              </div>
            );
          })}
              </div>
            </div>
          );
        }}
      </DataState>
    </div>
  );
}
