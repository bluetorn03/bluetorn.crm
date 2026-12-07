import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Loader2, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { bulkDeleteRecords, qk, type BulkAssignEntityType } from "@/lib/crm-api";
import { useSession } from "@/hooks/use-session";
import { toast } from "sonner";

const ENTITY_LABELS: Record<BulkAssignEntityType, { singular: string; plural: string }> = {
  lead: { singular: "lead", plural: "leads" },
  customer: { singular: "customer", plural: "customers" },
  property: { singular: "property", plural: "properties" },
  task: { singular: "task", plural: "tasks" },
  invoice: { singular: "invoice", plural: "invoices" },
};

export function BulkDeleteDialog({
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
  const { workspace, role, dbRole, can, isViewingAs } = useSession();
  const queryClient = useQueryClient();

  const isOwnerOrAdmin =
    !isViewingAs &&
    (dbRole === "owner" ||
      dbRole === "super_admin" ||
      role === "Owner" ||
      role === "Super Admin");
  const canDeleteEntity =
    isOwnerOrAdmin && (entityType !== "invoice" || can("finance.invoices.cancel"));

  const labels = ENTITY_LABELS[entityType];
  const count = selectedIds.length;
  const entityWord = count === 1 ? labels.singular : labels.plural;
  const exceedsBatchLimit = count > 200;

  const mutation = useMutation({
    mutationFn: () =>
      bulkDeleteRecords({
        workspaceId: workspace.id,
        entityType,
        ids: selectedIds,
      }),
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
      queryClient.invalidateQueries({ queryKey: qk.events(workspace.id) });

      const deletedWord = res.deletedCount === 1 ? labels.singular : labels.plural;
      if (res.deletedCount > 0) {
        const msg =
          res.skippedCount > 0
            ? `${res.deletedCount} ${deletedWord} deleted (${res.skippedCount} skipped).`
            : `${res.deletedCount} ${deletedWord} deleted permanently.`;
        toast.success(msg);
      } else {
        toast.info(res.skippedReasons[0] || `No ${labels.plural} were deleted.`);
      }

      onSuccess?.();
      onOpenChange(false);
    },
    onError: (err: Error) => {
      toast.error(err.message || `Failed to delete ${labels.plural}.`);
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {!canDeleteEntity ? (
          <>
            <DialogHeader>
              <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400">
                <ShieldAlert className="h-6 w-6" />
              </div>
              <DialogTitle className="text-center">Admin Permission Required</DialogTitle>
              <DialogDescription className="text-center pt-1">
                Standard users cannot delete records from the workspace. Please contact your
                workspace Admin / Owner if any data needs to be deleted.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="mt-4 sm:justify-center">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Close
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <DialogTitle className="text-center">
                Delete {count} {entityWord}?
              </DialogTitle>
              <DialogDescription className="text-center">
                Are you sure you want to permanently delete{" "}
                <strong className="text-foreground">
                  {count} {entityWord}
                </strong>
                ? This action cannot be undone.
              </DialogDescription>
            </DialogHeader>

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
                  Maximum 200 records can be deleted at once. Please narrow your selection.
                </span>
              </div>
            )}

            <DialogFooter className="gap-2 sm:gap-0 mt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={mutation.isPending}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => mutation.mutate()}
                disabled={mutation.isPending || count === 0 || exceedsBatchLimit}
              >
                {mutation.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                Delete {count} {entityWord}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
