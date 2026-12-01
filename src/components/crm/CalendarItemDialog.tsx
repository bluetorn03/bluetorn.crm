import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  Edit,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  RotateCcw,
  Trash2,
  UserCheck,
  UserRound,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/common/StatusBadge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  deleteEvent,
  deleteTask,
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
  computeRescheduledTimestamps,
  addDaysToDateKey,
  getOverdueDaysFromDateKeys,
  getTodayDateKey,
  type CalendarItem,
} from "@/lib/calendar-utils";
import { formatDate, formatMoney, formatTime, type CurrencyCode } from "@/lib/format";
import { formatWhatsAppUrl, normalizePhoneForTel } from "@/lib/communication";
import { formatErrorMessage } from "@/lib/error-formatter";
import { useSession } from "@/hooks/use-session";
import { toast } from "sonner";

const KIND_BADGE_STYLE: Record<CalendarItem["kind"], string> = {
  Visit: "border-primary/30 bg-primary/10 text-primary",
  "Follow-up":
    "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  Task: "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  Payment: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
};

export function CalendarItemDialog({
  open,
  onOpenChange,
  item,
  memberMap,
  leadMap,
  customerMap,
  propertyMap,
  onEditEvent,
  onEditTask,
  onAssignTask,
  onEditFollowUp,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: CalendarItem | null;
  memberMap: Map<string, string>;
  leadMap: Map<string, string>;
  customerMap: Map<string, string>;
  propertyMap: Map<string, string>;
  onEditEvent: (ev: CalendarEvent) => void;
  onEditTask: (task: Task) => void;
  onAssignTask: (task: Task) => void;
  onEditFollowUp: (lead: Lead) => void;
}) {
  const { workspace, user, role, dbRole, isViewingAs } = useSession();
  const queryClient = useQueryClient();
  const [confirmDelete, setConfirmDelete] = useState(false);

  const canAssign =
    !isViewingAs &&
    (role === "Owner" ||
      role === "Manager" ||
      role === "Super Admin" ||
      dbRole === "owner" ||
      dbRole === "manager" ||
      dbRole === "super_admin");
  const canDelete = !isViewingAs && dbRole !== "employee" && role !== "Employee";

  const invalidateAll = (leadId?: string | null) => {
    queryClient.invalidateQueries({ queryKey: qk.events(workspace.id) });
    queryClient.invalidateQueries({ queryKey: qk.tasks(workspace.id) });
    queryClient.invalidateQueries({ queryKey: qk.leads(workspace.id) });
    queryClient.invalidateQueries({ queryKey: ["dashboard", workspace.id] });
    if (leadId) {
      queryClient.invalidateQueries({ queryKey: qk.lead(leadId) });
      queryClient.invalidateQueries({ queryKey: qk.leadActivity(leadId) });
    }
  };

  const statusMutation = useMutation({
    mutationFn: async (nextStatus: string) => {
      if (!item) return;
      if (item.kind === "Visit" && item.rawEvent) {
        await updateEvent(item.rawEvent.id, { status: nextStatus });
      } else if (item.kind === "Task" && item.rawTask) {
        await updateTask(item.rawTask.id, { status: nextStatus });
      } else if (item.kind === "Follow-up" && item.rawLead && nextStatus === "Completed") {
        await updateLead(item.rawLead.id, { next_follow_up: null });
        await logLeadActivity({
          workspace_id: workspace.id,
          lead_id: item.rawLead.id,
          type: "Follow-up Completed",
          note: `Follow-up completed from Calendar (${formatDate(new Date().toISOString(), workspace.timezone)})`,
          actor_id: user.id,
          actor_label: user.name,
        }).catch(() => {});
      }
    },
    onSuccess: (_, nextStatus) => {
      invalidateAll(item?.rawLead?.id);
      toast.success(
        nextStatus === "Completed"
          ? `${item?.kind ?? "Item"} marked as completed.`
          : `Status updated to ${nextStatus}.`,
      );
      onOpenChange(false);
    },
    onError: (err: unknown) => {
      toast.error(formatErrorMessage(err, "Failed to update status."));
    },
  });

  const quickRescheduleMutation = useMutation({
    mutationFn: async (opts: { targetDateKey: string; targetStartMinutes?: number }) => {
      if (!item) return;
      const { startAt, endAt } = computeRescheduledTimestamps({
        item,
        targetDateKey: opts.targetDateKey,
        ...(opts.targetStartMinutes !== undefined
          ? { targetStartMinutes: opts.targetStartMinutes }
          : {}),
        timeZone: workspace.timezone,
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
          note: `Follow-up rescheduled to ${formatDate(startAt, workspace.timezone)} ${formatTime(startAt, workspace.timezone)}`,
          actor_id: user.id,
          actor_label: user.name,
        }).catch(() => {});
      }
    },
    onSuccess: () => {
      invalidateAll(item?.rawLead?.id);
      toast.success("Schedule updated.");
      onOpenChange(false);
    },
    onError: (err: unknown) => {
      toast.error(formatErrorMessage(err, "Failed to reschedule item."));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!item) return;
      if (item.kind === "Visit" && item.rawEvent) {
        await deleteEvent(item.rawEvent.id);
      } else if (item.kind === "Task" && item.rawTask) {
        await deleteTask(item.rawTask.id);
      }
    },
    onSuccess: () => {
      invalidateAll();
      toast.success(`${item?.kind ?? "Item"} deleted.`);
      setConfirmDelete(false);
      onOpenChange(false);
    },
    onError: (err: unknown) => {
      toast.error(formatErrorMessage(err, "Failed to delete item."));
    },
  });

  if (!item) return null;

  const busy =
    statusMutation.isPending || quickRescheduleMutation.isPending || deleteMutation.isPending;

  const todayKey = getTodayDateKey(workspace.timezone);
  const tomorrowKey = addDaysToDateKey(todayKey, 1);
  const plus1DayKey = addDaysToDateKey(item.dateKey, 1);
  const plus7DaysKey = addDaysToDateKey(item.dateKey, 7);
  const overdueDays = item.isOverdue ? getOverdueDaysFromDateKeys(item.dateKey, todayKey) : 0;
  const isEmployeeUser = dbRole === "employee" || role === "Employee";
  const canEditItem =
    !isViewingAs &&
    (!isEmployeeUser || item.assignedTo === user.id || item.createdBy === user.id);

  const assigneeName = item.assignedTo ? memberMap.get(item.assignedTo) || "Assigned" : "Unassigned";
  const leadName = item.leadId ? leadMap.get(item.leadId) : undefined;
  const customerName = item.customerId ? customerMap.get(item.customerId) : undefined;
  const propertyName = item.propertyId ? propertyMap.get(item.propertyId) : undefined;

  const leadPhone = item.rawLead?.phone;
  const telPhone = leadPhone ? normalizePhoneForTel(leadPhone) : null;
  const waUrl = leadPhone
    ? formatWhatsAppUrl(
        leadPhone,
        `Hi ${item.rawLead?.name ?? ""}, following up from ${workspace.name}.`,
      )
    : null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setConfirmDelete(false);
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-lg w-full max-w-[calc(100vw-2rem)] p-4 sm:p-6">
        <DialogHeader className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 pr-6">
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${KIND_BADGE_STYLE[item.kind]}`}
            >
              {item.kind === "Visit" ? item.rawEvent?.type || "Visit" : item.kind}
            </span>
            <StatusBadge label={item.status} />
            {item.isOverdue && overdueDays > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-red-500/10 border border-red-500/30 px-2 py-0.5 text-[11px] font-medium text-red-600 dark:text-red-400">
                <AlertTriangle className="h-3 w-3" /> Overdue by {overdueDays}d
              </span>
            )}
          </div>
          <DialogTitle className="text-left text-base sm:text-lg leading-snug">
            {item.title}
          </DialogTitle>
          <DialogDescription className="text-left text-xs flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            {item.allDay
              ? `Due date: ${formatDate(`${item.dateKey}T00:00:00Z`, "UTC")}`
              : `${formatDate(item.at, workspace.timezone)} · ${formatTime(item.at, workspace.timezone)}${
                  item.endAt ? ` – ${formatTime(item.endAt, workspace.timezone)}` : ""
                }`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          {/* Metadata summary box */}
          <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2 text-xs">
            {item.rawEvent?.location && (
              <div className="flex items-start gap-2">
                <MapPin className="h-3.5 w-3.5 text-muted-foreground mt-0.5 shrink-0" />
                <span className="text-foreground">{item.rawEvent.location}</span>
              </div>
            )}

            {item.kind !== "Payment" && (
              <div className="flex items-center gap-2">
                <UserRound className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                <span className="text-muted-foreground">Assigned:</span>
                <span className="font-medium text-foreground">{assigneeName}</span>
              </div>
            )}

            {item.kind === "Task" && item.rawTask && (
              <div className="flex items-center gap-2">
                <CalendarClock className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                <span className="text-muted-foreground">Priority:</span>
                <span className="font-medium text-foreground">{item.rawTask.priority}</span>
              </div>
            )}

            {item.kind === "Payment" && item.rawInvoice && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Invoice Total:</span>
                <span className="font-semibold text-foreground">
                  {formatMoney(
                    Number(item.rawInvoice.total) || 0,
                    (item.rawInvoice.currency as CurrencyCode) || "INR",
                  )}
                </span>
              </div>
            )}

            {(leadName || customerName || propertyName) && (
              <div className="flex flex-wrap gap-1.5 pt-1 border-t border-border/60">
                {item.leadId && leadName && (
                  <Link
                    to="/app/leads/$leadId"
                    params={{ leadId: item.leadId }}
                    onClick={() => onOpenChange(false)}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium hover:border-primary/50 hover:text-primary"
                  >
                    Lead: {leadName} <ArrowUpRight className="h-3 w-3" />
                  </Link>
                )}
                {item.customerId && customerName && (
                  <Link
                    to="/app/customers/$customerId"
                    params={{ customerId: item.customerId }}
                    onClick={() => onOpenChange(false)}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium hover:border-primary/50 hover:text-primary"
                  >
                    Customer: {customerName} <ArrowUpRight className="h-3 w-3" />
                  </Link>
                )}
                {item.propertyId && propertyName && (
                  <Link
                    to="/app/properties/$propertyId"
                    params={{ propertyId: item.propertyId }}
                    onClick={() => onOpenChange(false)}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium hover:border-primary/50 hover:text-primary"
                  >
                    <Building2 className="h-3 w-3" /> {propertyName}{" "}
                    <ArrowUpRight className="h-3 w-3" />
                  </Link>
                )}
              </div>
            )}

            {(item.rawEvent?.notes || item.rawTask?.description || item.rawLead?.requirement) && (
              <p className="text-muted-foreground pt-1 border-t border-border/60 whitespace-pre-wrap leading-relaxed">
                {item.rawEvent?.notes || item.rawTask?.description || item.rawLead?.requirement}
              </p>
            )}
          </div>

          {/* Quick communication actions for Follow-up leads */}
          {item.kind === "Follow-up" && (telPhone || waUrl) && (
            <div className="flex flex-wrap gap-2">
              {telPhone && (
                <Button asChild size="sm" variant="outline">
                  <a href={`tel:${telPhone}`}>
                    <Phone className="mr-1.5 h-3.5 w-3.5 text-emerald-600" /> Call {leadPhone}
                  </a>
                </Button>
              )}
              {waUrl && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => window.open(waUrl, "_blank", "noopener,noreferrer")}
                >
                  <MessageCircle className="mr-1.5 h-3.5 w-3.5 text-emerald-600" /> WhatsApp
                </Button>
              )}
            </div>
          )}

          {/* Quick 1-click reschedule options for actionable items */}
          {canEditItem && item.kind !== "Payment" && !item.isTerminal && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                Quick Reschedule
              </p>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  disabled={busy}
                  onClick={() =>
                    quickRescheduleMutation.mutate({
                      targetDateKey: tomorrowKey,
                      targetStartMinutes: 10 * 60,
                    })
                  }
                >
                  Tomorrow 10 AM
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  disabled={busy}
                  onClick={() => quickRescheduleMutation.mutate({ targetDateKey: plus1DayKey })}
                >
                  +1 Day
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  disabled={busy}
                  onClick={() => quickRescheduleMutation.mutate({ targetDateKey: plus7DaysKey })}
                >
                  +1 Week
                </Button>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="flex-col sm:flex-row sm:justify-between gap-2 pt-2 border-t border-border">
          {/* Left: Delete or View link */}
          <div className="flex items-center gap-2">
            {canDelete && (item.kind === "Visit" || item.kind === "Task") && (
              confirmDelete ? (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => deleteMutation.mutate()}
                >
                  {deleteMutation.isPending && (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  )}
                  Confirm Delete
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  disabled={busy}
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 className="mr-1.5 h-4 w-4" /> Delete
                </Button>
              )
            )}
          </div>

          {/* Right: Primary status & edit actions */}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {item.kind === "Payment" && item.rawInvoice && (
              <Button asChild size="sm" onClick={() => onOpenChange(false)}>
                <Link to="/app/finance/invoices/$invoiceId" params={{ invoiceId: item.rawInvoice.id }}>
                  Open Invoice <ArrowUpRight className="ml-1.5 h-3.5 w-3.5" />
                </Link>
              </Button>
            )}

            {canEditItem && item.kind === "Visit" && item.rawEvent && (
              <>
                {item.status !== "Completed" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => statusMutation.mutate("Completed")}
                  >
                    <CheckCircle2 className="mr-1.5 h-3.5 w-3.5 text-emerald-600" /> Complete
                  </Button>
                )}
                {item.status === "Scheduled" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => statusMutation.mutate("No Show")}
                  >
                    <XCircle className="mr-1.5 h-3.5 w-3.5 text-amber-600" /> No Show
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    onOpenChange(false);
                    onEditEvent(item.rawEvent!);
                  }}
                >
                  <Edit className="mr-1.5 h-3.5 w-3.5" /> Edit
                </Button>
              </>
            )}

            {canEditItem && item.kind === "Task" && item.rawTask && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    statusMutation.mutate(
                      item.rawTask!.status === "Completed" ? "Open" : "Completed",
                    )
                  }
                >
                  {item.rawTask.status === "Completed" ? (
                    <>
                      <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Reopen
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="mr-1.5 h-3.5 w-3.5 text-emerald-600" /> Complete
                    </>
                  )}
                </Button>
                {canAssign && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      onOpenChange(false);
                      onAssignTask(item.rawTask!);
                    }}
                  >
                    <UserCheck className="mr-1.5 h-3.5 w-3.5" /> Assign
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    onOpenChange(false);
                    onEditTask(item.rawTask!);
                  }}
                >
                  <Edit className="mr-1.5 h-3.5 w-3.5" /> Edit
                </Button>
              </>
            )}

            {canEditItem && item.kind === "Follow-up" && item.rawLead && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => statusMutation.mutate("Completed")}
                >
                  <CheckCircle2 className="mr-1.5 h-3.5 w-3.5 text-emerald-600" /> Mark Done
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    onOpenChange(false);
                    onEditFollowUp(item.rawLead!);
                  }}
                >
                  <Edit className="mr-1.5 h-3.5 w-3.5" /> Edit / Reschedule
                </Button>
              </>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
