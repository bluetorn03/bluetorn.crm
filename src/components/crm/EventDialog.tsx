import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarPlus, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DateTimeField } from "@/components/common/DateTimeField";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  createEvent,
  updateEvent,
  deleteEvent,
  listMembers,
  listLeads,
  listCustomers,
  listProperties,
  eventTypes,
  eventStatuses,
  qk,
  type CalendarEvent,
} from "@/lib/crm-api";
import { useSession } from "@/hooks/use-session";
import { formatErrorMessage } from "@/lib/error-formatter";
import { parseDbUtcTimestamp } from "@/lib/format";
import { toast } from "sonner";

const DURATION_PRESETS = [
  { label: "30m", minutes: 30 },
  { label: "1h", minutes: 60 },
  { label: "2h", minutes: 120 },
] as const;

function addMinutesIso(iso: string, minutes: number): string {
  const base = parseDbUtcTimestamp(iso) ?? new Date();
  return new Date(base.getTime() + minutes * 60000).toISOString();
}

function resolveDefaultStart(defaultStartAt?: string | null): string {
  if (defaultStartAt) {
    const parsed = parseDbUtcTimestamp(defaultStartAt);
    if (parsed) return parsed.toISOString();
  }
  const nextHour = new Date();
  nextHour.setHours(nextHour.getHours() + 1, 0, 0, 0);
  return nextHour.toISOString();
}

function buildInitialEventForm(params: {
  event?: CalendarEvent | null | undefined;
  defaultStartAt?: string | null | undefined;
  defaultLeadId?: string | null | undefined;
  defaultCustomerId?: string | null | undefined;
  defaultPropertyId?: string | null | undefined;
}) {
  const { event, defaultStartAt, defaultLeadId, defaultCustomerId, defaultPropertyId } = params;
  const startIso = event?.start_at
    ? (parseDbUtcTimestamp(event.start_at)?.toISOString() ?? resolveDefaultStart(defaultStartAt))
    : resolveDefaultStart(defaultStartAt);
  const endIso = event?.end_at
    ? (parseDbUtcTimestamp(event.end_at)?.toISOString() ?? addMinutesIso(startIso, 60))
    : addMinutesIso(startIso, 60);

  return {
    title: event?.title ?? "",
    type: event?.type ?? "Site Visit",
    status: event?.status ?? "Scheduled",
    start_at: startIso,
    end_at: endIso,
    location: event?.location ?? "",
    notes: event?.notes ?? "",
    assigned_to: event?.assigned_to ?? "unassigned",
    lead_id: event?.lead_id ?? defaultLeadId ?? "none",
    customer_id: event?.customer_id ?? defaultCustomerId ?? "none",
    property_id: event?.property_id ?? defaultPropertyId ?? "none",
  };
}

export function EventDialog({
  open,
  onOpenChange,
  event,
  defaultStartAt,
  defaultLeadId,
  defaultPropertyId,
  defaultCustomerId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  event?: CalendarEvent | null | undefined;
  defaultStartAt?: string | null | undefined;
  defaultLeadId?: string | null | undefined;
  defaultPropertyId?: string | null | undefined;
  defaultCustomerId?: string | null | undefined;
}) {
  const { workspace, user, role, dbRole } = useSession();
  const queryClient = useQueryClient();

  const canAssign =
    role === "Owner" ||
    role === "Manager" ||
    role === "Super Admin" ||
    dbRole === "owner" ||
    dbRole === "manager" ||
    dbRole === "super_admin";
  const canDelete = dbRole !== "employee" && role !== "Employee";
  const isEdit = Boolean(event);

  const [startError, setStartError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [form, setForm] = useState(() =>
    buildInitialEventForm({
      event,
      defaultStartAt,
      defaultLeadId,
      defaultCustomerId,
      defaultPropertyId,
    }),
  );

  useEffect(() => {
    setStartError(null);
    setConfirmDelete(false);
    setForm(
      buildInitialEventForm({
        event,
        defaultStartAt,
        defaultLeadId,
        defaultCustomerId,
        defaultPropertyId,
      }),
    );
  }, [event, open, defaultStartAt, defaultLeadId, defaultPropertyId, defaultCustomerId]);

  const membersQuery = useQuery({
    queryKey: qk.members(workspace.id),
    queryFn: () => listMembers(workspace.id),
    enabled: !!workspace.id && open,
  });

  const leadsQuery = useQuery({
    queryKey: qk.leads(workspace.id),
    queryFn: () => listLeads(workspace.id),
    enabled: !!workspace.id && open,
  });

  const customersQuery = useQuery({
    queryKey: qk.customers(workspace.id),
    queryFn: () => listCustomers(workspace.id),
    enabled: !!workspace.id && open,
  });

  const propertiesQuery = useQuery({
    queryKey: qk.properties(workspace.id),
    queryFn: () => listProperties(workspace.id),
    enabled: !!workspace.id && open,
  });

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload: Partial<CalendarEvent> = {
        title: form.title.trim(),
        type: form.type,
        status: form.status,
        start_at: form.start_at,
        end_at: form.end_at || null,
        location: form.location.trim() || null,
        notes: form.notes.trim() || null,
        lead_id: form.lead_id === "none" ? null : form.lead_id,
        customer_id: form.customer_id === "none" ? null : form.customer_id,
        property_id: form.property_id === "none" ? null : form.property_id,
      };
      if (canAssign) {
        payload.assigned_to = form.assigned_to === "unassigned" ? null : form.assigned_to;
      }

      if (isEdit && event) {
        return updateEvent(event.id, payload);
      }
      return createEvent({
        ...payload,
        workspace_id: workspace.id,
        created_by: user.id,
        title: form.title.trim(),
        start_at: form.start_at,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.events(workspace.id) });
      queryClient.invalidateQueries({ queryKey: ["dashboard", workspace.id] });
      toast.success(isEdit ? "Event updated." : "Event scheduled.");
      onOpenChange(false);
    },
    onError: (err: unknown) => {
      toast.error(formatErrorMessage(err, "Failed to save calendar event."));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => {
      if (!event) throw new Error("No event selected.");
      return deleteEvent(event.id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.events(workspace.id) });
      queryClient.invalidateQueries({ queryKey: ["dashboard", workspace.id] });
      toast.success("Event deleted.");
      onOpenChange(false);
    },
    onError: (err: unknown) => {
      toast.error(formatErrorMessage(err, "Failed to delete calendar event."));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setStartError(null);

    if (!form.title.trim()) {
      toast.error("Event title is required.");
      return;
    }
    if (!form.start_at) {
      setStartError("Please pick a valid start date and time.");
      toast.error("Please pick a valid start date and time.");
      return;
    }
    if (form.end_at && new Date(form.end_at).getTime() < new Date(form.start_at).getTime()) {
      toast.error("End time cannot be earlier than start time.");
      return;
    }
    saveMutation.mutate();
  };

  const activeDurationMinutes = (() => {
    if (!form.start_at || !form.end_at) return null;
    const diff = Math.round(
      (new Date(form.end_at).getTime() - new Date(form.start_at).getTime()) / 60000,
    );
    return diff > 0 ? diff : null;
  })();

  const busy = saveMutation.isPending || deleteMutation.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg w-full max-w-[calc(100vw-2rem)] p-4 sm:p-6">
        <form onSubmit={handleSubmit} noValidate>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CalendarPlus className="h-5 w-5 text-primary shrink-0" />
              {isEdit ? "Edit Visit / Event" : "Schedule Visit / Event"}
            </DialogTitle>
            <DialogDescription>
              Plan site visits, client meetings, or calls and link them to CRM records.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4 min-w-0 w-full">
            <div className="space-y-1.5">
              <Label htmlFor="evTitle">Title *</Label>
              <Input
                id="evTitle"
                placeholder="e.g. Site visit at Sea Breeze Tower"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="evType">Type</Label>
                <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
                  <SelectTrigger id="evType">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {eventTypes.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="evStatus">Status</Label>
                <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v })}>
                  <SelectTrigger id="evStatus">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {eventStatuses.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <DateTimeField
                id="evStart"
                label="Start Date & Time *"
                value={form.start_at}
                onChange={(next) => {
                  setStartError(null);
                  const nextStart = next ?? "";
                  const duration = activeDurationMinutes ?? 60;
                  setForm({
                    ...form,
                    start_at: nextStart,
                    end_at: nextStart ? addMinutesIso(nextStart, duration) : "",
                  });
                }}
                {...(startError ? { error: startError } : {})}
                withTime
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="evEnd">End Date & Time</Label>
                <div className="flex items-center gap-1">
                  {DURATION_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      disabled={!form.start_at}
                      onClick={() =>
                        setForm({
                          ...form,
                          end_at: addMinutesIso(form.start_at, preset.minutes),
                        })
                      }
                      className={
                        "rounded border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer " +
                        (activeDurationMinutes === preset.minutes
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border text-muted-foreground hover:text-foreground")
                      }
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
              <DateTimeField
                id="evEnd"
                value={form.end_at || null}
                onChange={(next) => setForm({ ...form, end_at: next ?? "" })}
                withTime
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="evLocation">Location / Meeting Link</Label>
                <Input
                  id="evLocation"
                  placeholder="Site address or call link"
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="evAssignee">Assigned Employee</Label>
                {canAssign ? (
                  <Select
                    value={form.assigned_to}
                    onValueChange={(v) => setForm({ ...form, assigned_to: v })}
                  >
                    <SelectTrigger id="evAssignee">
                      <SelectValue placeholder="Unassigned" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="unassigned">Unassigned</SelectItem>
                      {membersQuery.data?.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.full_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-foreground font-medium h-9 flex items-center">
                    {membersQuery.data?.find(
                      (m) => m.id === (event?.assigned_to ?? user.id),
                    )?.full_name || user.name}
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="evNotes">Notes</Label>
              <Textarea
                id="evNotes"
                placeholder="Visit checklist, client preferences, or gate instructions..."
                rows={2}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </div>

            <div className="space-y-2.5 pt-2 border-t border-border">
              <p className="text-xs font-semibold text-muted-foreground">
                Link to CRM Record (Optional)
              </p>
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="evLead" className="text-[11px]">
                    Lead
                  </Label>
                  <Select
                    value={form.lead_id}
                    onValueChange={(v) => setForm({ ...form, lead_id: v })}
                  >
                    <SelectTrigger id="evLead" className="text-xs">
                      <SelectValue placeholder="None" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      {leadsQuery.data?.map((l) => (
                        <SelectItem key={l.id} value={l.id}>
                          {l.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="evCustomer" className="text-[11px]">
                    Customer
                  </Label>
                  <Select
                    value={form.customer_id}
                    onValueChange={(v) => setForm({ ...form, customer_id: v })}
                  >
                    <SelectTrigger id="evCustomer" className="text-xs">
                      <SelectValue placeholder="None" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      {customersQuery.data?.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="evProperty" className="text-[11px]">
                    Property
                  </Label>
                  <Select
                    value={form.property_id}
                    onValueChange={(v) => setForm({ ...form, property_id: v })}
                  >
                    <SelectTrigger id="evProperty" className="text-xs">
                      <SelectValue placeholder="None" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      {propertiesQuery.data?.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:justify-between">
            <div>
              {isEdit && canDelete && (
                confirmDelete ? (
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={busy}
                    onClick={() => deleteMutation.mutate()}
                  >
                    {deleteMutation.isPending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                    Confirm Delete
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    disabled={busy}
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 className="mr-1.5 h-4 w-4" /> Delete
                  </Button>
                )
              )}
            </div>

            <div className="flex items-center gap-2 justify-end">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {saveMutation.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                {isEdit ? "Save Event" : "Schedule Event"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
