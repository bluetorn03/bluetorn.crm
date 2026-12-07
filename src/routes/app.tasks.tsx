import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckSquare,
  Plus,
  Loader2,
  Edit,
  Trash2,
  MoreVertical,
  Calendar,
  UserCheck,
  Users,
  Search,
  X,
} from "lucide-react";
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
  listTasks,
  listMembers,
  createTask,
  updateTask,
  deleteTask,
  qk,
  type Task,
} from "@/lib/crm-api";
import { useSession } from "@/hooks/use-session";
import { useBulkSelection } from "@/hooks/use-bulk-selection";
import { useDisplayPagination } from "@/hooks/use-display-pagination";
import { formatDate, formatTime, parseDbUtcTimestamp } from "@/lib/format";
import { getOverdueDays } from "@/lib/date-utils";
import { TaskDialog } from "@/components/crm/TaskDialog";
import { AssignTaskDialog } from "@/components/crm/AssignTaskDialog";
import { BulkSelectionBar, SelectModeToggle } from "@/components/crm/BulkSelectionBar";
import { BulkAssignDialog } from "@/components/crm/BulkAssignDialog";
import { BulkDeleteDialog } from "@/components/crm/BulkDeleteDialog";
import { toast } from "sonner";

export const Route = createFileRoute("/app/tasks")({
  head: () => ({
    meta: [
      { title: "Tasks · BLUETORN CRM" },
      { name: "description", content: "Today, upcoming and completed work across your team." },
      { property: "og:title", content: "Tasks · BLUETORN CRM" },
      { property: "og:description", content: "Today, upcoming and completed work in one list." },
    ],
  }),
  component: TasksPage,
});

function TasksPage() {
  const { workspace, user, role, dbRole, can, isViewingAs } = useSession();
  const canFilterAssignee = can("view.allRecords");
  const queryClient = useQueryClient();

  const canAssign =
    !isViewingAs &&
    (role === "Owner" ||
      role === "Manager" ||
      role === "Super Admin" ||
      dbRole === "owner" ||
      dbRole === "manager" ||
      dbRole === "super_admin");
  const canBulkSelect = !isViewingAs;

  const [titleInput, setTitleInput] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [assigningTask, setAssigningTask] = useState<Task | null>(null);
  const [bulkAssignOpen, setBulkAssignOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  // Live filter states
  const [q, setQ] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [assignedFilter, setAssignedFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const selection = useBulkSelection();

  const tasksQuery = useQuery({
    queryKey: qk.tasks(workspace.id),
    queryFn: () => listTasks(workspace.id),
    enabled: !!workspace.id,
  });

  const membersQuery = useQuery({
    queryKey: qk.members(workspace.id),
    queryFn: () => listMembers(workspace.id),
    enabled: !!workspace.id && (canFilterAssignee || canAssign),
    staleTime: 5 * 60 * 1000,
  });
  const memberMap = useMemo(
    () => new Map((membersQuery.data ?? []).map((m) => [m.id, m.full_name])),
    [membersQuery.data],
  );

  // Order tasks deterministically by display group (Overdue -> Today -> Upcoming -> Completed)
  // before applying the Display Records pagination slice so urgent tasks always show first.
  const orderedFilteredTasks = useMemo(() => {
    const taskList = tasksQuery.data ?? [];
    const filtered = taskList.filter((t) => {
      if (q) {
        const qLower = q.toLowerCase();
        const matchTitle = t.title.toLowerCase().includes(qLower);
        const matchDesc = (t.description || "").toLowerCase().includes(qLower);
        if (!matchTitle && !matchDesc) return false;
      }
      if (priorityFilter !== "all" && t.priority !== priorityFilter) {
        return false;
      }
      if (canFilterAssignee && assignedFilter !== "all") {
        if (assignedFilter === "unassigned" && t.assigned_to) return false;
        if (assignedFilter !== "unassigned" && t.assigned_to !== assignedFilter) return false;
      }
      if (dateFrom || dateTo) {
        const targetDate = t.due_at || t.created_at;
        const ts = parseDbUtcTimestamp(targetDate);
        if (!ts) return false;
        const dateStr = ts.toISOString().slice(0, 10);
        if (dateFrom && dateStr < dateFrom) return false;
        if (dateTo && dateStr > dateTo) return false;
      }
      return true;
    });

    const now = new Date();
    const todayStr = now.toDateString();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const open = filtered.filter((t) => t.status === "Open" || t.status === "In Progress");
    const overdue = open.filter((t) => t.due_at && new Date(t.due_at) < todayStart);
    const overdueIds = new Set(overdue.map((t) => t.id));
    const today = open.filter(
      (t) =>
        !overdueIds.has(t.id) &&
        t.due_at &&
        new Date(t.due_at).toDateString() === todayStr,
    );
    const upcoming = open.filter(
      (t) =>
        !overdueIds.has(t.id) &&
        (!t.due_at ||
          (new Date(t.due_at).toDateString() !== todayStr &&
            new Date(t.due_at) >= todayStart)),
    );
    const completed = filtered.filter((t) => t.status === "Completed");
    const other = filtered.filter(
      (t) => t.status !== "Open" && t.status !== "In Progress" && t.status !== "Completed",
    );
    return [...overdue, ...today, ...upcoming, ...completed, ...other];
  }, [tasksQuery.data, q, priorityFilter, canFilterAssignee, assignedFilter, dateFrom, dateTo]);

  const pagination = useDisplayPagination(orderedFilteredTasks, 10);
  const visibleTaskIds = useMemo(
    () => pagination.paginatedItems.map((t) => t.id),
    [pagination.paginatedItems],
  );
  const allFilteredTaskIds = useMemo(
    () => orderedFilteredTasks.map((t) => t.id),
    [orderedFilteredTasks],
  );

  const createMutation = useMutation({
    mutationFn: (title: string) =>
      createTask({
        workspace_id: workspace.id,
        created_by: user.id,
        title,
        priority: "Medium",
        status: "Open",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.tasks(workspace.id) });
      queryClient.invalidateQueries({ queryKey: qk.events(workspace.id) });
      setTitleInput("");
      toast.success("Task added successfully.");
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to create task.");
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => updateTask(id, { status }),
    onSuccess: (_, { status }) => {
      queryClient.invalidateQueries({ queryKey: qk.tasks(workspace.id) });
      queryClient.invalidateQueries({ queryKey: qk.events(workspace.id) });
      toast.success(status === "Completed" ? "Task marked as completed." : "Task reopened.");
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to update task.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteTask(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.tasks(workspace.id) });
      queryClient.invalidateQueries({ queryKey: qk.events(workspace.id) });
      toast.success("Task deleted successfully.");
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to delete task.");
    },
  });

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    const title = titleInput.trim();
    if (!title) {
      toast.error("Please enter a task title.");
      return;
    }
    createMutation.mutate(title);
  };

  const handleToggleStatus = (id: string, currentStatus: string) => {
    const nextStatus = currentStatus === "Completed" ? "Open" : "Completed";
    toggleMutation.mutate({ id, status: nextStatus });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tasks"
        description="Today, upcoming and done."
        actions={
          <Button
            size="sm"
            onClick={() => {
              setEditingTask(null);
              setDialogOpen(true);
            }}
          >
            <Plus className="mr-1.5 h-4 w-4" /> Add Task
          </Button>
        }
      />

      <TaskDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditingTask(null);
        }}
        task={editingTask}
      />

      <AssignTaskDialog
        open={!!assigningTask}
        onOpenChange={(open) => !open && setAssigningTask(null)}
        task={assigningTask}
      />

      <form onSubmit={handleAddTask} className="flex gap-2">
        <Input
          placeholder="Add a new task quickly… (e.g. Call Rajesh about 3BHK flat)"
          value={titleInput}
          onChange={(e) => setTitleInput(e.target.value)}
          className="flex-1"
        />
        <Button type="submit" disabled={createMutation.isPending}>
          {createMutation.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <>
              <Plus className="mr-1.5 h-4 w-4" /> Add
            </>
          )}
        </Button>
      </form>

      {/* Tasks Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="text-muted-foreground absolute top-2.5 left-3 h-4 w-4" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search tasks..."
            className="pl-9 h-9 text-xs"
          />
        </div>

        {/* Priority Filter */}
        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer h-9"
        >
          <option value="all">All Priorities</option>
          <option value="High">High</option>
          <option value="Medium">Medium</option>
          <option value="Low">Low</option>
        </select>

        {/* Assignee Filter - Visible only to users with view.allRecords permission (Owner/Admin or authorized roles) */}
        {canFilterAssignee && (
          <select
            value={assignedFilter}
            onChange={(e) => setAssignedFilter(e.target.value)}
            className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer h-9"
          >
            <option value="all">All Assignees</option>
            <option value="unassigned">Unassigned</option>
            {(membersQuery.data ?? []).map((m) => (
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

        {/* Reset button */}
        {(dateFrom || dateTo || priorityFilter !== "all" || (canFilterAssignee && assignedFilter !== "all") || q) && (
          <button
            onClick={() => {
              setDateFrom("");
              setDateTo("");
              setPriorityFilter("all");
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
          visibleIds={visibleTaskIds}
          allFilteredIds={allFilteredTaskIds}
          selectedVisibleCount={selection.countSelectedIn(allFilteredTaskIds)}
          isAllPageSelected={selection.isAllSelected(visibleTaskIds)}
          entitySingular="task"
          entityPlural="tasks"
          onTogglePage={() => selection.toggleAll(visibleTaskIds)}
          onSelectAllFiltered={() => selection.selectAll(allFilteredTaskIds)}
          onClearSelection={() => selection.deselectAll()}
          onKeepVisibleOnly={() =>
            selection.replaceSelection(
              selection.selectedIds.filter((id) => allFilteredTaskIds.includes(id)),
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
        entityType="task"
        selectedIds={selection.selectedIds}
        onSuccess={() => selection.deselectAll()}
      />
      <BulkDeleteDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        entityType="task"
        selectedIds={selection.selectedIds}
        onSuccess={() => selection.deselectAll()}
      />

      <DataState query={tasksQuery} loadingLabel="Loading tasks…">
        {() => {
          const visibleTaskList = pagination.paginatedItems;
          const now = new Date();
          const todayStr = now.toDateString();
          const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

          const open = visibleTaskList.filter((t) => t.status === "Open" || t.status === "In Progress");

          const overdue = open.filter((t) => t.due_at && new Date(t.due_at) < todayStart);
          const overdueIds = new Set(overdue.map((t) => t.id));

          const groups = [
            {
              label: "Overdue",
              items: overdue,
              isOverdue: true,
            },
            {
              label: "Today",
              items: open.filter(
                (t) =>
                  !overdueIds.has(t.id) &&
                  t.due_at &&
                  new Date(t.due_at).toDateString() === todayStr,
              ),
              isOverdue: false,
            },
            {
              label: "Upcoming",
              items: open.filter(
                (t) =>
                  !overdueIds.has(t.id) &&
                  (!t.due_at ||
                    (new Date(t.due_at).toDateString() !== todayStr &&
                      new Date(t.due_at) >= todayStart)),
              ),
              isOverdue: false,
            },
            {
              label: "Completed",
              items: visibleTaskList.filter((t) => t.status === "Completed"),
              isOverdue: false,
            },
          ];

          return (
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-card overflow-hidden">
                <DisplayRecordsHeader
                  totalCount={pagination.totalCount}
                  startItem={pagination.startItem}
                  endItem={pagination.endItem}
                  pageSize={pagination.pageSize}
                  pageSizeOptions={pagination.pageSizeOptions}
                  onPageSizeChange={pagination.handlePageSizeChange}
                  entitySingular="task"
                  entityPlural="tasks"
                  leftExtra={
                    canBulkSelect && visibleTaskIds.length > 0 ? (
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
              </div>
              {groups.map((g) => (
                <SectionCard
                  key={g.label}
                  title={g.label}
                  description={`${g.items.length} task(s)`}
                  bodyClassName="p-0"
                >
                  {g.items.length === 0 ? (
                    <div className="p-4">
                      <EmptyState
                        icon={CheckSquare}
                        title={
                          g.isOverdue ? "No overdue tasks" : `Nothing ${g.label.toLowerCase()}`
                        }
                        description={
                          g.isOverdue
                            ? "All tasks are on schedule."
                            : "Add a task above to keep the day moving."
                        }
                      />
                    </div>
                  ) : (
                    <ul className="divide-border divide-y">
                      {g.items.map((t) => {
                        const overdueDays = g.isOverdue && t.due_at ? getOverdueDays(t.due_at) : 0;
                        const assignedMemberName = t.assigned_to
                          ? memberMap.get(t.assigned_to) || "Assigned"
                          : "Unassigned";
                        const checked = selection.isSelected(t.id);
                        return (
                          <li
                            key={t.id}
                            className={
                              "hover:bg-accent/40 flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5 transition-colors" +
                              (g.isOverdue ? " border-l-2 border-l-red-500" : "") +
                              (checked ? " bg-primary/5" : "")
                            }
                          >
                            {canBulkSelect && selection.showCheckboxes && (
                              <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
                                <Checkbox
                                  checked={checked}
                                  onCheckedChange={() => selection.toggleItem(t.id)}
                                  aria-label={`Select task ${t.title}`}
                                />
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <p
                                  className={
                                    "truncate text-sm font-medium " +
                                    (t.status === "Completed"
                                      ? "text-muted-foreground line-through"
                                      : "")
                                  }
                                >
                                  {t.title}
                                </p>
                              </div>
                              <p className="text-muted-foreground truncate text-xs mt-0.5">
                                {t.priority} priority · Assigned:{" "}
                                <span className="text-foreground font-medium">
                                  {assignedMemberName}
                                </span>
                                {t.description ? ` · ${t.description}` : ""}
                              </p>
                              {g.isOverdue && overdueDays > 0 && (
                                <p className="text-red-600 dark:text-red-400 text-xs font-medium mt-1">
                                  <AlertTriangle className="inline-block h-3 w-3 mr-0.5 -mt-0.5" />
                                  Overdue by {overdueDays} day{overdueDays === 1 ? "" : "s"}
                                </p>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-2">
                              {t.due_at && (
                                <span
                                  className={
                                    "text-xs hidden sm:inline-block " +
                                    (g.isOverdue
                                      ? "text-red-600 dark:text-red-400 font-medium"
                                      : "text-muted-foreground")
                                  }
                                >
                                  {formatDate(t.due_at)} {formatTime(t.due_at)}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => handleToggleStatus(t.id, t.status)}
                                className="cursor-pointer"
                                disabled={toggleMutation.isPending}
                              >
                                <StatusBadge label={t.status} />
                              </button>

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
                                  <DropdownMenuItem
                                    onClick={() => handleToggleStatus(t.id, t.status)}
                                  >
                                    <CheckSquare className="mr-2 h-4 w-4" />
                                    {t.status === "Completed"
                                      ? "Mark as Open"
                                      : "Mark as Completed"}
                                  </DropdownMenuItem>
                                  {canAssign && (
                                    <DropdownMenuItem onClick={() => setAssigningTask(t)}>
                                      <UserCheck className="mr-2 h-4 w-4" />
                                      {t.assigned_to ? "Reassign Task" : "Assign Task"}
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuItem
                                    onClick={() => {
                                      setEditingTask(t);
                                      setDialogOpen(true);
                                    }}
                                  >
                                    <Edit className="mr-2 h-4 w-4" /> Edit Task
                                  </DropdownMenuItem>
                                  {g.isOverdue && (
                                    <DropdownMenuItem
                                      onClick={() => {
                                        setEditingTask(t);
                                        setDialogOpen(true);
                                      }}
                                    >
                                      <Calendar className="mr-2 h-4 w-4" /> Reschedule
                                    </DropdownMenuItem>
                                  )}
                                  {dbRole !== "employee" && (
                                    <>
                                      <DropdownMenuSeparator />
                                      <DropdownMenuItem
                                        className="text-destructive focus:bg-destructive/10 focus:text-destructive"
                                        onClick={() => deleteMutation.mutate(t.id)}
                                      >
                                        <Trash2 className="mr-2 h-4 w-4" /> Delete Task
                                      </DropdownMenuItem>
                                    </>
                                  )}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </SectionCard>
              ))}
              <div className="rounded-xl border border-border bg-card overflow-hidden">
                <PaginationFooter
                  page={pagination.page}
                  totalPages={pagination.totalPages}
                  totalCount={pagination.totalCount}
                  startItem={pagination.startItem}
                  endItem={pagination.endItem}
                  onPageChange={pagination.setPage}
                />
              </div>
            </div>
          );
        }}
      </DataState>
    </div>
  );
}
