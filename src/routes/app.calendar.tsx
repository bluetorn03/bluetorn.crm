import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Plus,
  Search,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/common/PageHeader";
import { SectionCard } from "@/components/common/SectionCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  listCustomers,
  listEvents,
  listInvoices,
  listLeads,
  listMembers,
  listProperties,
  listTasks,
  logLeadActivity,
  qk,
  updateEvent,
  updateLead,
  updateTask,
  type CalendarEvent,
  type Lead,
  type Task,
} from "@/lib/crm-api";
import {
  buildCalendarItems,
  computeRescheduledTimestamps,
  formatCalendarPeriodTitle,
  getOverdueDaysFromDateKeys,
  getTodayDateKey,
  getWeekGridDateKeys,
  stepAnchorDateKey,
  zonedWallTimeToUtcIso,
  type CalendarItem,
  type CalendarItemKind,
  type CalendarViewMode,
} from "@/lib/calendar-utils";
import { useSession } from "@/hooks/use-session";
import { formatDate, formatTime } from "@/lib/format";
import { formatErrorMessage } from "@/lib/error-formatter";
import { cn } from "@/lib/utils";
import {
  AgendaCalendarView,
  MonthCalendarView,
  TimeGridCalendarView,
} from "@/components/crm/CalendarViews";
import { EventDialog } from "@/components/crm/EventDialog";
import { TaskDialog } from "@/components/crm/TaskDialog";
import { AssignTaskDialog } from "@/components/crm/AssignTaskDialog";
import { ScheduleFollowUpDialog } from "@/components/crm/ScheduleFollowUpDialog";
import { CalendarItemDialog } from "@/components/crm/CalendarItemDialog";
import {
  CalendarCreateChooserDialog,
  type ScheduleEntityChoice,
} from "@/components/crm/CalendarCreateChooserDialog";
import { toast } from "sonner";

export const Route = createFileRoute("/app/calendar")({
  head: () => ({
    meta: [
      { title: "Calendar · BLUETORN CRM" },
      {
        name: "description",
        content: "Visits, follow-ups, meetings and payment due dates in one calendar.",
      },
      { property: "og:title", content: "Calendar · BLUETORN CRM" },
      {
        property: "og:description",
        content: "Visits, follow-ups and payment dates in one calendar.",
      },
    ],
  }),
  component: CalendarPage,
});

const VIEW_MODES: CalendarViewMode[] = ["Month", "Week", "Day", "Agenda"];

const KIND_FILTER_STYLES: Record<CalendarItemKind, { active: string; inactive: string }> = {
  Visit: {
    active: "border-primary/40 bg-primary/15 text-primary",
    inactive: "border-border bg-card text-muted-foreground opacity-65 hover:opacity-100",
  },
  "Follow-up": {
    active:
      "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
    inactive: "border-border bg-card text-muted-foreground opacity-65 hover:opacity-100",
  },
  Task: {
    active: "border-blue-500/40 bg-blue-500/15 text-blue-700 dark:text-blue-300",
    inactive: "border-border bg-card text-muted-foreground opacity-65 hover:opacity-100",
  },
  Payment: {
    active: "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300",
    inactive: "border-border bg-card text-muted-foreground opacity-65 hover:opacity-100",
  },
};

function CalendarPage() {
  const { workspace, user, role, dbRole, can, isViewingAs } = useSession();
  const queryClient = useQueryClient();
  const timeZone = workspace.timezone || "Asia/Kolkata";
  const canViewFinance = can("finance.view");
  const canFilterAssignee = can("view.allRecords");
  const isEmployeeUser = dbRole === "employee" || role === "Employee";

  const todayDateKey = getTodayDateKey(timeZone);

  const [view, setView] = useState<CalendarViewMode>("Month");
  const [anchorDateKey, setAnchorDateKey] = useState<string>(todayDateKey);
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayDateKey);

  // Filters
  const [enabledKinds, setEnabledKinds] = useState<Record<CalendarItemKind, boolean>>({
    Visit: true,
    "Follow-up": true,
    Task: true,
    Payment: true,
  });
  const [searchQuery, setSearchQuery] = useState("");
  const [assignedFilter, setAssignedFilter] = useState("all");
  const [showCompleted, setShowCompleted] = useState(false);
  const [overdueExpanded, setOverdueExpanded] = useState(false);

  // Modals / Dialog state
  const [selectedItem, setSelectedItem] = useState<CalendarItem | null>(null);
  const [chooserOpen, setChooserOpen] = useState(false);
  const [slotIso, setSlotIso] = useState<string | null>(null);

  const [eventDialogOpen, setEventDialogOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);

  const [taskDialogOpen, setTaskDialogOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [assigningTask, setAssigningTask] = useState<Task | null>(null);

  const [followUpDialogOpen, setFollowUpDialogOpen] = useState(false);
  const [editingFollowUpLead, setEditingFollowUpLead] = useState<Lead | null>(null);

  // Queries
  const eventsQuery = useQuery({
    queryKey: qk.events(workspace.id),
    queryFn: () => listEvents(workspace.id),
    enabled: !!workspace.id,
  });

  const tasksQuery = useQuery({
    queryKey: qk.tasks(workspace.id),
    queryFn: () => listTasks(workspace.id),
    enabled: !!workspace.id,
  });

  const leadsQuery = useQuery({
    queryKey: qk.leads(workspace.id),
    queryFn: () => listLeads(workspace.id),
    enabled: !!workspace.id,
  });

  const invoicesQuery = useQuery({
    queryKey: qk.invoices(workspace.id),
    queryFn: () => listInvoices(workspace.id),
    enabled: !!workspace.id && canViewFinance,
  });

  const membersQuery = useQuery({
    queryKey: qk.members(workspace.id),
    queryFn: () => listMembers(workspace.id),
    enabled: !!workspace.id,
  });

  const customersQuery = useQuery({
    queryKey: qk.customers(workspace.id),
    queryFn: () => listCustomers(workspace.id),
    enabled: !!workspace.id && Boolean(selectedItem),
  });

  const propertiesQuery = useQuery({
    queryKey: qk.properties(workspace.id),
    queryFn: () => listProperties(workspace.id),
    enabled: !!workspace.id && (Boolean(selectedItem) || searchQuery.trim().length > 0),
  });

  const canModifyItem = (item: CalendarItem) =>
    !isViewingAs &&
    (!isEmployeeUser || item.assignedTo === user.id || item.createdBy === user.id);

  const memberMap = useMemo(
    () => new Map((membersQuery.data ?? []).map((m) => [m.id, m.full_name])),
    [membersQuery.data],
  );
  const leadMap = useMemo(
    () => new Map((leadsQuery.data ?? []).map((l) => [l.id, l.name])),
    [leadsQuery.data],
  );
  const customerMap = useMemo(
    () => new Map((customersQuery.data ?? []).map((c) => [c.id, c.name])),
    [customersQuery.data],
  );
  const propertyMap = useMemo(
    () => new Map((propertiesQuery.data ?? []).map((p) => [p.id, p.name])),
    [propertiesQuery.data],
  );

  // Build & filter unified calendar items
  const allItems = useMemo(
    () =>
      buildCalendarItems({
        events: eventsQuery.data ?? [],
        leads: leadsQuery.data ?? [],
        tasks: tasksQuery.data ?? [],
        invoices: canViewFinance ? (invoicesQuery.data ?? []) : [],
        timeZone,
        includeCompleted: showCompleted,
      }),
    [
      eventsQuery.data,
      leadsQuery.data,
      tasksQuery.data,
      invoicesQuery.data,
      canViewFinance,
      timeZone,
      showCompleted,
    ],
  );

  const visibleKinds: CalendarItemKind[] = canViewFinance
    ? ["Visit", "Follow-up", "Task", "Payment"]
    : ["Visit", "Follow-up", "Task"];

  const baseFilteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allItems.filter((item) => {
      if (q) {
        const titleMatch = item.title.toLowerCase().includes(q);
        const subMatch = (item.subtitle || "").toLowerCase().includes(q);
        const leadName = item.leadId ? (leadMap.get(item.leadId) || "").toLowerCase() : "";
        const propName = item.propertyId
          ? (propertyMap.get(item.propertyId) || "").toLowerCase()
          : "";
        if (!titleMatch && !subMatch && !leadName.includes(q) && !propName.includes(q)) {
          return false;
        }
      }
      if (canFilterAssignee && assignedFilter !== "all") {
        if (assignedFilter === "unassigned" && item.assignedTo) return false;
        if (assignedFilter !== "unassigned" && item.assignedTo !== assignedFilter) return false;
      }
      return true;
    });
  }, [allItems, searchQuery, canFilterAssignee, assignedFilter, leadMap, propertyMap]);

  const kindCounts = useMemo(() => {
    const counts: Record<CalendarItemKind, number> = {
      Visit: 0,
      "Follow-up": 0,
      Task: 0,
      Payment: 0,
    };
    for (const item of baseFilteredItems) {
      counts[item.kind] += 1;
    }
    return counts;
  }, [baseFilteredItems]);

  const filteredItems = useMemo(
    () => baseFilteredItems.filter((item) => enabledKinds[item.kind]),
    [baseFilteredItems, enabledKinds],
  );

  const itemsByDate = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const item of filteredItems) {
      const arr = map.get(item.dateKey);
      if (arr) {
        arr.push(item);
      } else {
        map.set(item.dateKey, [item]);
      }
    }
    return map;
  }, [filteredItems]);

  const overdueItems = useMemo(
    () => filteredItems.filter((item) => item.isOverdue),
    [filteredItems],
  );

  // Drag-and-drop rescheduling
  const dragMoveMutation = useMutation({
    mutationFn: async (opts: {
      item: CalendarItem;
      targetDateKey: string;
      targetStartMinutes?: number | undefined;
    }) => {
      const { item, targetDateKey, targetStartMinutes } = opts;
      const { startAt, endAt } = computeRescheduledTimestamps({
        item,
        targetDateKey,
        targetStartMinutes,
        timeZone,
      });

      if (item.kind === "Visit" && item.rawEvent) {
        await updateEvent(item.rawEvent.id, {
          start_at: startAt,
          ...(item.rawEvent.end_at ? { end_at: endAt } : {}),
        });
      } else if (item.kind === "Task" && item.rawTask) {
        await updateTask(item.rawTask.id, { due_at: startAt });
      } else if (item.kind === "Follow-up" && item.rawLead) {
        await updateLead(item.rawLead.id, { next_follow_up: startAt });
        await logLeadActivity({
          workspace_id: workspace.id,
          lead_id: item.rawLead.id,
          type: "Follow-up",
          note: `Follow-up rescheduled on Calendar to ${formatDate(startAt, timeZone)} ${formatTime(startAt, timeZone)}`,
          actor_id: user.id,
          actor_label: user.name,
        }).catch(() => {});
      }
      return startAt;
    },
    onSuccess: (startAt, vars) => {
      queryClient.invalidateQueries({ queryKey: qk.events(workspace.id) });
      queryClient.invalidateQueries({ queryKey: qk.tasks(workspace.id) });
      queryClient.invalidateQueries({ queryKey: qk.leads(workspace.id) });
      queryClient.invalidateQueries({ queryKey: ["dashboard", workspace.id] });
      if (vars.item.rawLead) {
        queryClient.invalidateQueries({ queryKey: qk.lead(vars.item.rawLead.id) });
        queryClient.invalidateQueries({ queryKey: qk.leadActivity(vars.item.rawLead.id) });
      }
      toast.success(
        `Moved "${vars.item.title}" to ${formatDate(startAt, timeZone)} ${formatTime(startAt, timeZone)}.`,
      );
    },
    onError: (err: unknown) => {
      toast.error(formatErrorMessage(err, "Failed to reschedule item."));
    },
  });

  const handleSlotClick = (dateKey: string, minutes: number) => {
    if (isViewingAs) return;
    const hour = Math.floor(minutes / 60);
    const minute = minutes % 60;
    const iso = zonedWallTimeToUtcIso(dateKey, hour, minute, timeZone);
    setSlotIso(iso);
    setChooserOpen(true);
  };

  const handleOpenQuickSchedule = () => {
    if (isViewingAs) return;
    const iso = zonedWallTimeToUtcIso(selectedDateKey || todayDateKey, 10, 0, timeZone);
    setSlotIso(iso);
    setChooserOpen(true);
  };

  const handleChooserPick = (choice: ScheduleEntityChoice) => {
    if (choice === "event") {
      setEditingEvent(null);
      setEventDialogOpen(true);
    } else if (choice === "task") {
      setEditingTask(null);
      setTaskDialogOpen(true);
    } else {
      setEditingFollowUpLead(null);
      setFollowUpDialogOpen(true);
    }
  };

  const toggleKind = (kind: CalendarItemKind) => {
    setEnabledKinds((prev) => ({ ...prev, [kind]: !prev[kind] }));
  };

  const activeFiltersExist =
    Boolean(searchQuery.trim()) ||
    (canFilterAssignee && assignedFilter !== "all") ||
    showCompleted ||
    visibleKinds.some((k) => !enabledKinds[k]);

  const weekKeys = useMemo(() => getWeekGridDateKeys(anchorDateKey), [anchorDateKey]);
  const periodTitle = formatCalendarPeriodTitle(anchorDateKey, view);

  const isLoading =
    eventsQuery.isLoading || tasksQuery.isLoading || leadsQuery.isLoading;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Calendar"
        description="One unified schedule for visits, lead follow-ups, tasks, and payment dues."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="border-border bg-card flex gap-0.5 rounded-lg border p-1">
              {VIEW_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setView(mode)}
                  className={cn(
                    "rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                    view === mode
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {mode}
                </button>
              ))}
            </div>

            {!isViewingAs && (
              <Button size="sm" onClick={handleOpenQuickSchedule}>
                <Plus className="mr-1.5 h-4 w-4" /> Schedule
              </Button>
            )}
          </div>
        }
      />

      {/* Calendar Navigation & Filter Toolbar */}
      <div className="bg-card border-border elev-1 flex flex-col gap-3 rounded-xl border p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-8 w-8"
              aria-label="Previous period"
              onClick={() => setAnchorDateKey((k) => stepAnchorDateKey(k, view, -1))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 px-3 text-xs"
              onClick={() => {
                setAnchorDateKey(todayDateKey);
                setSelectedDateKey(todayDateKey);
              }}
            >
              Today
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-8 w-8"
              aria-label="Next period"
              onClick={() => setAnchorDateKey((k) => stepAnchorDateKey(k, view, 1))}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
            <h2 className="ml-2 text-sm font-semibold sm:text-base">{periodTitle}</h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {visibleKinds.map((kind) => {
              const active = enabledKinds[kind];
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => toggleKind(kind)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-all cursor-pointer",
                    active ? KIND_FILTER_STYLES[kind].active : KIND_FILTER_STYLES[kind].inactive,
                  )}
                >
                  <span>{kind}</span>
                  <span className="rounded-full bg-background/70 px-1.5 py-0 text-[10px] font-semibold">
                    {kindCounts[kind]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-2.5">
          <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
            <Search className="text-muted-foreground absolute top-2.5 left-3 h-3.5 w-3.5" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search visits, tasks, follow-ups..."
              className="h-8 pl-8 text-xs"
            />
          </div>

          {canFilterAssignee && (
            <select
              value={assignedFilter}
              onChange={(e) => setAssignedFilter(e.target.value)}
              className="border-border bg-background text-foreground focus:ring-primary h-8 cursor-pointer rounded-md border px-2.5 text-xs focus:ring-1 focus:outline-none"
            >
              <option value="all">All Team Members</option>
              <option value="unassigned">Unassigned</option>
              {(membersQuery.data ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.full_name}
                </option>
              ))}
            </select>
          )}

          <label className="border-border bg-background hover:bg-accent/40 inline-flex h-8 cursor-pointer items-center gap-2 rounded-md border px-2.5 text-xs font-medium select-none">
            <input
              type="checkbox"
              checked={showCompleted}
              onChange={(e) => setShowCompleted(e.target.checked)}
              className="accent-primary h-3.5 w-3.5 cursor-pointer"
            />
            Show completed
          </label>

          {activeFiltersExist && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setAssignedFilter("all");
                setShowCompleted(false);
                setEnabledKinds({ Visit: true, "Follow-up": true, Task: true, Payment: true });
              }}
              className="border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 inline-flex h-8 items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer"
            >
              Reset <X className="h-3 w-3" />
            </button>
          )}

          <span className="text-muted-foreground ml-auto hidden text-[11px] lg:inline">
            Click any day or time slot to schedule · Drag items to reschedule
          </span>
        </div>
      </div>

      {/* Collapsible Overdue Strip */}
      {overdueItems.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-red-500/30 bg-red-500/[0.06]">
          <button
            type="button"
            onClick={() => setOverdueExpanded((o) => !o)}
            className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-red-500/10 cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs sm:text-sm font-medium text-red-700 dark:text-red-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                <strong>{overdueItems.length}</strong> overdue item
                {overdueItems.length === 1 ? "" : "s"} require attention
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 dark:text-red-300">
              {overdueExpanded ? "Hide" : "Review & Reschedule"}
              {overdueExpanded ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </span>
          </button>

          {overdueExpanded && (
            <ul className="divide-border bg-card max-h-72 divide-y overflow-y-auto border-t border-red-500/20">
              {overdueItems.map((item) => {
                const overdueDays = getOverdueDaysFromDateKeys(item.dateKey, todayDateKey);
                return (
                  <li key={item.uid}>
                    <button
                      type="button"
                      onClick={() => setSelectedItem(item)}
                      className="hover:bg-accent/40 grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-l-2 border-l-red-500 px-4 py-2.5 text-left transition-colors cursor-pointer"
                    >
                      <span
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-[11px] font-medium shrink-0",
                          KIND_FILTER_STYLES[item.kind].active,
                        )}
                      >
                        {item.kind}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{item.title}</p>
                        <p className="text-muted-foreground text-xs">
                          Due:{" "}
                          {item.allDay
                            ? formatDate(`${item.dateKey}T00:00:00Z`, "UTC")
                            : `${formatDate(item.at, timeZone)} ${formatTime(item.at, timeZone)}`}
                          {overdueDays > 0 && (
                            <span className="ml-2 font-medium text-red-600 dark:text-red-400">
                              · {overdueDays}d overdue
                            </span>
                          )}
                        </p>
                      </div>
                      <span className="text-primary text-xs font-medium shrink-0">Manage</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Main Calendar View */}
      {isLoading ? (
        <SectionCard>
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <CalendarDays className="h-5 w-5 animate-pulse text-primary" />
            Loading calendar schedule…
          </div>
        </SectionCard>
      ) : view === "Month" ? (
        <MonthCalendarView
          anchorDateKey={anchorDateKey}
          todayDateKey={todayDateKey}
          selectedDateKey={selectedDateKey}
          onSelectDateKey={setSelectedDateKey}
          itemsByDate={itemsByDate}
          readOnly={isViewingAs}
          canModifyItem={canModifyItem}
          onItemClick={setSelectedItem}
          onSlotClick={handleSlotClick}
          onDropMove={(item, targetDateKey) =>
            dragMoveMutation.mutate({ item, targetDateKey })
          }
        />
      ) : view === "Week" ? (
        <TimeGridCalendarView
          dateKeys={weekKeys}
          todayDateKey={todayDateKey}
          itemsByDate={itemsByDate}
          timeZone={timeZone}
          readOnly={isViewingAs}
          canModifyItem={canModifyItem}
          onSelectDayHeader={(dk) => {
            setAnchorDateKey(dk);
            setSelectedDateKey(dk);
            setView("Day");
          }}
          onItemClick={setSelectedItem}
          onSlotClick={handleSlotClick}
          onDropMove={(item, targetDateKey, targetMinutes) =>
            dragMoveMutation.mutate({ item, targetDateKey, targetStartMinutes: targetMinutes })
          }
        />
      ) : view === "Day" ? (
        <TimeGridCalendarView
          dateKeys={[anchorDateKey]}
          todayDateKey={todayDateKey}
          itemsByDate={itemsByDate}
          timeZone={timeZone}
          readOnly={isViewingAs}
          canModifyItem={canModifyItem}
          onItemClick={setSelectedItem}
          onSlotClick={handleSlotClick}
          onDropMove={(item, targetDateKey, targetMinutes) =>
            dragMoveMutation.mutate({ item, targetDateKey, targetStartMinutes: targetMinutes })
          }
        />
      ) : (
        <AgendaCalendarView
          dateKeys={weekKeys}
          itemsByDate={itemsByDate}
          timeZone={timeZone}
          readOnly={isViewingAs}
          onItemClick={setSelectedItem}
          onSlotClick={handleSlotClick}
        />
      )}

      {/* Dialogs */}
      <CalendarCreateChooserDialog
        open={chooserOpen}
        onOpenChange={setChooserOpen}
        slotIso={slotIso}
        onChoose={handleChooserPick}
      />

      <CalendarItemDialog
        open={Boolean(selectedItem)}
        onOpenChange={(open) => !open && setSelectedItem(null)}
        item={selectedItem}
        memberMap={memberMap}
        leadMap={leadMap}
        customerMap={customerMap}
        propertyMap={propertyMap}
        onEditEvent={(ev) => {
          setEditingEvent(ev);
          setEventDialogOpen(true);
        }}
        onEditTask={(task) => {
          setEditingTask(task);
          setTaskDialogOpen(true);
        }}
        onAssignTask={(task) => setAssigningTask(task)}
        onEditFollowUp={(lead) => {
          setEditingFollowUpLead(lead);
          setFollowUpDialogOpen(true);
        }}
      />

      <EventDialog
        open={eventDialogOpen}
        onOpenChange={(open) => {
          setEventDialogOpen(open);
          if (!open) setEditingEvent(null);
        }}
        event={editingEvent}
        defaultStartAt={slotIso}
      />

      <TaskDialog
        open={taskDialogOpen}
        onOpenChange={(open) => {
          setTaskDialogOpen(open);
          if (!open) setEditingTask(null);
        }}
        task={editingTask}
        defaultDueAt={slotIso}
      />

      <AssignTaskDialog
        open={Boolean(assigningTask)}
        onOpenChange={(open) => !open && setAssigningTask(null)}
        task={assigningTask}
      />

      <ScheduleFollowUpDialog
        open={followUpDialogOpen}
        onOpenChange={(open) => {
          setFollowUpDialogOpen(open);
          if (!open) setEditingFollowUpLead(null);
        }}
        lead={editingFollowUpLead}
        defaultDate={slotIso}
      />
    </div>
  );
}
