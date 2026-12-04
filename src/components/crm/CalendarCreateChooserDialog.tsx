import { CalendarClock, CheckSquare, MapPin } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatDate, formatTime } from "@/lib/format";
import { useSession } from "@/hooks/use-session";

export type ScheduleEntityChoice = "event" | "task" | "followup";

export function CalendarCreateChooserDialog({
  open,
  onOpenChange,
  slotIso,
  onChoose,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slotIso: string | null;
  onChoose: (choice: ScheduleEntityChoice) => void;
}) {
  const { workspace } = useSession();

  const slotLabel = slotIso
    ? `${formatDate(slotIso, workspace.timezone)} · ${formatTime(slotIso, workspace.timezone)}`
    : "Choose what to schedule";

  const options: Array<{
    choice: ScheduleEntityChoice;
    title: string;
    description: string;
    icon: typeof MapPin;
    accent: string;
  }> = [
    {
      choice: "event",
      title: "Site Visit / Meeting / Call",
      description: "Schedule a property visit, meeting, or client call with duration & location.",
      icon: MapPin,
      accent: "bg-primary/10 text-primary border-primary/25",
    },
    {
      choice: "task",
      title: "Task",
      description: "Create an actionable team task with priority, due time, and assignee.",
      icon: CheckSquare,
      accent: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/25",
    },
    {
      choice: "followup",
      title: "Lead Follow-Up",
      description: "Set or update the next follow-up reminder and log activity for a lead.",
      icon: CalendarClock,
      accent: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25",
    },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md w-full max-w-[calc(100vw-2rem)] p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>Schedule on Calendar</DialogTitle>
          <DialogDescription>{slotLabel}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-2.5 pt-2">
          {options.map((opt) => (
            <button
              key={opt.choice}
              type="button"
              onClick={() => {
                onOpenChange(false);
                onChoose(opt.choice);
              }}
              className="border-border bg-card hover:border-primary/50 hover:bg-accent/40 flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors cursor-pointer"
            >
              <span
                className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg border ${opt.accent}`}
              >
                <opt.icon className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-foreground">{opt.title}</p>
                <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                  {opt.description}
                </p>
              </div>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
