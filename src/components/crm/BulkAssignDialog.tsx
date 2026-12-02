import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Loader2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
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
  bulkAssignRecords,
  listMembers,
  qk,
  type BulkAssignEntityType,
} from "@/lib/crm-api";
import { useSession } from "@/hooks/use-session";
import { toast } from "sonner";

const ENTITY_LABELS: Record<BulkAssignEntityType, { singular: string; plural: string }> = {
  lead: { singular: "lead", plural: "leads" },
  customer: { singular: "customer", plural: "customers" },
  property: { singular: "property", plural: "properties" },
  task: { singular: "task", plural: "tasks" },
  invoice: { singular: "invoice", plural: "invoices" },
};

export function BulkAssignDialog({
  open,
  onOpenChange,
  entityType,
  selectedIds,
  onSuccess,
  extraWarning,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entityType: BulkAssignEntityType;
  selectedIds: string[];
  onSuccess?: () => void;
  extraWarning?: string | null;
}) {
  const { workspace } = useSession();
  const queryClient = useQueryClient();
  const [assignedTo, setAssignedTo] = useState<string>("unassigned");

  useEffect(() => {
    if (open) {
      setAssignedTo("unassigned");
    }
  }, [open]);

  const membersQuery = useQuery({
    queryKey: qk.members(workspace.id),
    queryFn: () => listMembers(workspace.id),
    enabled: !!workspace.id && open,
    staleTime: 5 * 60 * 1000,
  });

  const activeMembers = useMemo(
    () => (membersQuery.data ?? []).filter((m) => Boolean(m.is_active)),
    [membersQuery.data],
  );

  const labels = ENTITY_LABELS[entityType];
  const count = selectedIds.length;
  const entityWord = count === 1 ? labels.singular : labels.plural;

  const mutation = useMutation({
    mutationFn: async () => {
      const targetAssignedTo = assignedTo === "unassigned" ? null : assignedTo;
      return bulkAssignRecords({
        workspaceId: workspace.id,
        entityType,
        ids: selectedIds,
        assignedTo: targetAssignedTo,
      });
    },
    onSuccess: (res) => {
      if (entityType === "lead") {
        queryClient.invalidateQueries({ queryKey: qk.leads(workspace.id) });
        queryClient.invalidateQueries({ queryKey: ["lead"] });
        queryClient.invalidateQueries({ queryKey: ["lead-activity"] });
      } else if (entityType === "customer") {
        queryClient.invalidateQueries({ queryKey: qk.customers(workspace.id) });
        queryClient.invalidateQueries({ queryKey: ["customer"] });
      } else if (entityType === "property") {
        queryClient.invalidateQueries({ queryKey: qk.properties(workspace.id) });
        queryClient.invalidateQueries({ queryKey: ["property"] });
      } else if (entityType === "task") {
        queryClient.invalidateQueries({ queryKey: qk.tasks(workspace.id) });
      } else if (entityType === "invoice") {
        queryClient.invalidateQueries({ queryKey: qk.invoices(workspace.id) });
        queryClient.invalidateQueries({ queryKey: ["invoice"] });
      }
      queryClient.invalidateQueries({ queryKey: ["dashboard", workspace.id] });
      queryClient.invalidateQueries({ queryKey: qk.notifications() });
      queryClient.invalidateQueries({ queryKey: qk.notificationCount() });

      const updatedWord = res.updatedCount === 1 ? labels.singular : labels.plural;
      const parts: string[] = [];
      if (res.updatedCount > 0) {
        parts.push(
          assignedTo === "unassigned"
            ? `${res.updatedCount} ${updatedWord} unassigned`
            : `${res.updatedCount} ${updatedWord} assigned to ${res.targetAssigneeName}`,
        );
      } else {
        parts.push(`No ${labels.plural} needed changes`);
      }
      if (res.unchangedCount > 0) {
        parts.push(`${res.unchangedCount} already assigned`);
      }
      if (res.skippedCount > 0) {
        parts.push(`${res.skippedCount} skipped`);
      }

      toast.success(parts.join(" · ") + ".");
      onSuccess?.();
      onOpenChange(false);
    },
    onError: (err: Error) => {
      toast.error(err.message || `Failed to bulk assign ${labels.plural}.`);
    },
  });

  const exceedsBatchLimit = count > 200;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (count === 0 || exceedsBatchLimit) return;
            mutation.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" />
              Bulk Assign {labels.plural.charAt(0).toUpperCase() + labels.plural.slice(1)}
            </DialogTitle>
            <DialogDescription>
              Update owner for <strong className="text-foreground">{count}</strong> selected{" "}
              {entityWord} in this workspace.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="rounded-md border border-border bg-muted/40 p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Selected {labels.plural}:</span>
                <span className="font-semibold text-foreground">{count}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Action:</span>
                <span className="font-medium text-foreground">
                  {assignedTo === "unassigned" ? "Remove owner (Unassign)" : "Assign / Reassign"}
                </span>
              </div>
            </div>

            {extraWarning && (
              <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{extraWarning}</span>
              </div>
            )}

            {exceedsBatchLimit && (
              <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Maximum 200 records can be bulk assigned at once. Please narrow your selection.
                </span>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="bulkAssignMember">Select Active Team Member</Label>
              <Select value={assignedTo} onValueChange={setAssignedTo}>
                <SelectTrigger id="bulkAssignMember">
                  <SelectValue placeholder="Select team member" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unassigned">Unassigned (No owner)</SelectItem>
                  {activeMembers.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.full_name} {m.email ? `(${m.email})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {membersQuery.data && activeMembers.length < membersQuery.data.length && (
                <p className="text-[11px] text-muted-foreground">
                  Inactive team members are hidden from assignment.
                </p>
              )}
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={mutation.isPending || count === 0 || exceedsBatchLimit}
            >
              {mutation.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {assignedTo === "unassigned"
                ? `Unassign ${count} ${entityWord}`
                : `Assign ${count} ${entityWord}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
