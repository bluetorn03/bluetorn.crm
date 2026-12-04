import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  MapPin,
  Plus,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SectionCard } from "@/components/common/SectionCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import {
  formatDayCellHeading,
  formatMinutes12h,
  getMonthGridDateKeys,
  layoutDayTimedItems,
  type CalendarItem,
  type CalendarItemKind,
} from "@/lib/calendar-utils";
import { formatDate, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const KIND_CHIP_CLASSES: Record<CalendarItemKind, string> = {
  Visit:
    "border-primary/35 bg-primary/12 text-primary hover:bg-primary/20",
  "Follow-up":
    "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20",
  Task:
    "border-blue-500/35 bg-blue-500/12 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20",
  Payment:
    "border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20",
};

const KIND_DOT_CLASSES: Record<CalendarItemKind, string> = {
  Visit: "bg-primary",
  "Follow-up": "bg-emerald-500",
  Task: "bg-blue-500",
  Payment: "bg-amber-500",
};

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const HOUR_HEIGHT_PX = 52;
const HOURS = Array.from({ length: 24 }, (_, i) => i);

function formatHourAxis(hour24: number): string {
  if (hour24 === 0) return "12 AM";
  if (hour24 < 12) return `${hour24} AM`;
  if (hour24 === 12) return "12 PM";
  return `${hour24 - 12} PM`;
}

function canDragItem(
  item: CalendarItem,
  readOnly: boolean,
  canModifyItem?: (item: CalendarItem) => boolean,
): boolean {
  if (readOnly || item.kind === "Payment") return false;
  return canModifyItem ? canModifyItem(item) : true;
}

function EventPill({
  item,
  readOnly,
  canModifyItem,
  onClick,
  onDragStartItem,
  onDragEndItem,
}: {
  item: CalendarItem;
  readOnly: boolean;
  canModifyItem?: ((item: CalendarItem) => boolean) | undefined;
  onClick: (item: CalendarItem) => void;
  onDragStartItem: (item: CalendarItem) => void;
  onDragEndItem: () => void;
}) {
  const draggable = canDragItem(item, readOnly, canModifyItem);
  return (
    <button
      type="button"
      draggable={draggable}
      onDragStart={(e) => {
        if (!draggable) return;
        e.stopPropagation();
        e.dataTransfer.setData("text/plain", item.uid);
        e.dataTransfer.effectAllowed = "move";
        onDragStartItem(item);
      }}
      onDragEnd={() => onDragEndItem()}
      onClick={(e) => {
        e.stopPropagation();
        onClick(item);
      }}
      title={`${item.allDay ? "Due" : formatMinutes12h(item.startMinutes)} · ${item.title}`}
      className={cn(
        "group flex w-full items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-left text-[11px] leading-tight transition-colors cursor-pointer",
        KIND_CHIP_CLASSES[item.kind],
        item.isOverdue && "border-l-2 border-l-red-500",
        item.isTerminal && "opacity-60 line-through",
        draggable && "active:cursor-grabbing",
      )}
    >
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", KIND_DOT_CLASSES[item.kind])} />
      {!item.allDay && (
        <span className="shrink-0 font-semibold tabular-nums opacity-85">
          {formatMinutes12h(item.startMinutes).replace(":00 ", "")}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate font-medium">{item.title}</span>
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/*                                 MONTH VIEW                                 */
/* -------------------------------------------------------------------------- */

export function MonthCalendarView({
  anchorDateKey,
  todayDateKey,
  selectedDateKey,
  onSelectDateKey,
  itemsByDate,
  readOnly,
  canModifyItem,
  onItemClick,
  onSlotClick,
  onDropMove,
}: {
  anchorDateKey: string;
  todayDateKey: string;
  selectedDateKey: string;
  onSelectDateKey: (dateKey: string) => void;
  itemsByDate: Map<string, CalendarItem[]>;
  readOnly: boolean;
  canModifyItem?: ((item: CalendarItem) => boolean) | undefined;
  onItemClick: (item: CalendarItem) => void;
  onSlotClick: (dateKey: string, minutes: number) => void;
  onDropMove: (item: CalendarItem, targetDateKey: string) => void;
}) {
  const monthPrefix = anchorDateKey.slice(0, 7);
  const gridKeys = useMemo(() => getMonthGridDateKeys(anchorDateKey), [anchorDateKey]);

  const [draggedItem, setDraggedItem] = useState<CalendarItem | null>(null);
  const [dragOverDateKey, setDragOverDateKey] = useState<string | null>(null);

  const selectedDayItems = itemsByDate.get(selectedDateKey) ?? [];

  return (
    <div className="space-y-4">
      <div className="bg-card border-border elev-1 overflow-hidden rounded-xl border">
        {/* Weekday Header */}
        <div className="border-border bg-muted/40 grid grid-cols-7 border-b">
          {WEEKDAY_LABELS.map((day) => (
            <div
              key={day}
              className="text-muted-foreground py-2 text-center text-[11px] font-semibold tracking-wider uppercase"
            >
              {day}
            </div>
          ))}
        </div>

        {/* Desktop / Tablet Month Matrix */}
        <div className="hidden sm:grid sm:grid-cols-7">
          {gridKeys.map((dateKey, idx) => {
            const isCurrentMonth = dateKey.startsWith(monthPrefix);
            const isToday = dateKey === todayDateKey;
            const dayItems = itemsByDate.get(dateKey) ?? [];
            const visibleItems = dayItems.slice(0, 3);
            const overflowCount = Math.max(0, dayItems.length - visibleItems.length);
            const { dayNumber, monthShort } = formatDayCellHeading(dateKey);
            const isDragOver = dragOverDateKey === dateKey;

            return (
              <div
                key={dateKey}
                onClick={() => {
                  onSelectDateKey(dateKey);
                  if (!readOnly) onSlotClick(dateKey, 10 * 60);
                }}
                onDragOver={(e) => {
                  if (!draggedItem || readOnly) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (dragOverDateKey !== dateKey) setDragOverDateKey(dateKey);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setDragOverDateKey((prev) => (prev === dateKey ? null : prev));
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverDateKey(null);
                  if (draggedItem && draggedItem.dateKey !== dateKey) {
                    onDropMove(draggedItem, dateKey);
                  }
                  setDraggedItem(null);
                }}
                className={cn(
                  "group/cell border-border relative flex min-h-[118px] flex-col gap-1 border-r border-b p-1.5 transition-colors",
                  (idx + 1) % 7 === 0 && "border-r-0",
                  !isCurrentMonth && "bg-muted/25",
                  isToday && "bg-primary/5",
                  isDragOver && "bg-primary/12 ring-2 ring-inset ring-primary/60",
                  !readOnly && "cursor-pointer hover:bg-accent/25",
                )}
              >
                <div className="flex items-center justify-between gap-1 px-0.5">
                  <span
                    className={cn(
                      "inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-semibold",
                      isToday
                        ? "bg-primary text-primary-foreground"
                        : isCurrentMonth
                          ? "text-foreground"
                          : "text-muted-foreground/55",
                    )}
                  >
                    {dayNumber === 1 ? `${monthShort} 1` : dayNumber}
                  </span>

                  {!readOnly && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSlotClick(dateKey, 10 * 60);
                      }}
                      aria-label={`Schedule on ${dateKey}`}
                      className="text-muted-foreground hover:bg-primary hover:text-primary-foreground flex h-5 w-5 items-center justify-center rounded opacity-0 transition-opacity group-hover/cell:opacity-100 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex flex-1 flex-col gap-1">
                  {visibleItems.map((item) => (
                    <EventPill
                      key={item.uid}
                      item={item}
                      readOnly={readOnly}
                      canModifyItem={canModifyItem}
                      onClick={onItemClick}
                      onDragStartItem={setDraggedItem}
                      onDragEndItem={() => {
                        setDraggedItem(null);
                        setDragOverDateKey(null);
                      }}
                    />
                  ))}

                  {overflowCount > 0 && (
                    <Popover>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          onClick={(e) => e.stopPropagation()}
                          className="text-primary hover:bg-primary/10 w-full rounded px-1.5 py-0.5 text-left text-[11px] font-semibold transition-colors cursor-pointer"
                        >
                          +{overflowCount} more
                        </button>
                      </PopoverTrigger>
                      <PopoverContent
                        align="start"
                        className="w-72 p-3 space-y-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-between border-b border-border pb-2">
                          <span className="text-xs font-semibold">
                            {formatDate(`${dateKey}T00:00:00Z`, "UTC")} · {dayItems.length} items
                          </span>
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() => onSlotClick(dateKey, 10 * 60)}
                              className="text-primary hover:underline inline-flex items-center gap-1 text-xs font-medium cursor-pointer"
                            >
                              <Plus className="h-3 w-3" /> Add
                            </button>
                          )}
                        </div>
                        <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
                          {dayItems.map((item) => (
                            <EventPill
                              key={item.uid}
                              item={item}
                              readOnly={readOnly}
                              canModifyItem={canModifyItem}
                              onClick={onItemClick}
                              onDragStartItem={setDraggedItem}
                              onDragEndItem={() => {
                                setDraggedItem(null);
                                setDragOverDateKey(null);
                              }}
                            />
                          ))}
                        </div>
                      </PopoverContent>
                    </Popover>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Mobile Compact Month Grid */}
        <div className="grid grid-cols-7 sm:hidden">
          {gridKeys.map((dateKey, idx) => {
            const isCurrentMonth = dateKey.startsWith(monthPrefix);
            const isToday = dateKey === todayDateKey;
            const isSelected = dateKey === selectedDateKey;
            const dayItems = itemsByDate.get(dateKey) ?? [];
            const { dayNumber } = formatDayCellHeading(dateKey);

            return (
              <button
                key={dateKey}
                type="button"
                onClick={() => onSelectDateKey(dateKey)}
                className={cn(
                  "border-border flex h-13 flex-col items-center justify-center gap-1 border-r border-b p-1 transition-colors cursor-pointer",
                  (idx + 1) % 7 === 0 && "border-r-0",
                  !isCurrentMonth && "bg-muted/25 text-muted-foreground/50",
                  isSelected && "bg-primary/12 ring-2 ring-inset ring-primary/60",
                )}
              >
                <span
                  className={cn(
                    "inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold",
                    isToday && "bg-primary text-primary-foreground",
                    !isToday && isSelected && "text-primary",
                  )}
                >
                  {dayNumber}
                </span>
                <div className="flex h-1.5 items-center gap-0.5">
                  {dayItems.slice(0, 3).map((item) => (
                    <span
                      key={item.uid}
                      className={cn("h-1.5 w-1.5 rounded-full", KIND_DOT_CLASSES[item.kind])}
                    />
                  ))}
                  {dayItems.length > 3 && (
                    <span className="text-muted-foreground text-[9px] leading-none font-bold">
                      +
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Mobile Selected Day Agenda */}
      <div className="sm:hidden">
        <SectionCard
          title={formatDate(`${selectedDateKey}T00:00:00Z`, "UTC")}
          description={`${selectedDayItems.length} scheduled item(s)`}
          action={
            !readOnly ? (
              <button
                type="button"
                onClick={() => onSlotClick(selectedDateKey, 10 * 60)}
                className="bg-primary text-primary-foreground inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            ) : undefined
          }
          bodyClassName="p-0"
        >
          {selectedDayItems.length === 0 ? (
            <p className="text-muted-foreground p-4 text-center text-xs">
              Nothing scheduled on this day.
            </p>
          ) : (
            <AgendaItemList items={selectedDayItems} onItemClick={onItemClick} />
          )}
        </SectionCard>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                          TIME GRID VIEW (WEEK & DAY)                       */
/* -------------------------------------------------------------------------- */

export function TimeGridCalendarView({
  dateKeys,
  todayDateKey,
  itemsByDate,
  timeZone,
  readOnly,
  canModifyItem,
  onSelectDayHeader,
  onItemClick,
  onSlotClick,
  onDropMove,
}: {
  dateKeys: string[];
  todayDateKey: string;
  itemsByDate: Map<string, CalendarItem[]>;
  timeZone: string;
  readOnly: boolean;
  canModifyItem?: ((item: CalendarItem) => boolean) | undefined;
  onSelectDayHeader?: ((dateKey: string) => void) | undefined;
  onItemClick: (item: CalendarItem) => void;
  onSlotClick: (dateKey: string, minutes: number) => void;
  onDropMove: (item: CalendarItem, targetDateKey: string, targetMinutes: number) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [draggedItem, setDraggedItem] = useState<CalendarItem | null>(null);
  const [hoverSlot, setHoverSlot] = useState<{ dateKey: string; hour: number } | null>(null);
  const [nowMinutes, setNowMinutes] = useState<number>(() => {
    const now = new Date();
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const h = Number(parts.find((p) => p.type === "hour")?.value ?? 9);
    const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
    return (h === 24 ? 0 : h) * 60 + m;
  });

  // Scroll to 8:00 AM on mount for immediate daytime visibility
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 7.5 * HOUR_HEIGHT_PX;
    }
  }, []);

  useEffect(() => {
    const id = setInterval(() => {
      const now = new Date();
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(now);
      const h = Number(parts.find((p) => p.type === "hour")?.value ?? 9);
      const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
      setNowMinutes((h === 24 ? 0 : h) * 60 + m);
    }, 60000);
    return () => clearInterval(id);
  }, [timeZone]);

  const isMultiDay = dateKeys.length > 1;
  const hasAnyAllDay = dateKeys.some((dk) =>
    (itemsByDate.get(dk) ?? []).some((i) => i.allDay),
  );

  return (
    <div className="bg-card border-border elev-1 overflow-hidden rounded-xl border">
      <div className="overflow-x-auto">
        <div className={cn(isMultiDay ? "min-w-[740px]" : "min-w-full")}>
          {/* Column Headers */}
          <div
            className="border-border bg-muted/40 grid border-b"
            style={{ gridTemplateColumns: `64px repeat(${dateKeys.length}, minmax(0, 1fr))` }}
          >
            <div className="border-border flex items-center justify-center border-r px-2 py-2.5 text-[10px] font-semibold text-muted-foreground uppercase">
              Time
            </div>
            {dateKeys.map((dk) => {
              const { weekdayShort, dayNumber, monthShort } = formatDayCellHeading(dk);
              const isToday = dk === todayDateKey;
              return (
                <button
                  key={dk}
                  type="button"
                  onClick={() => onSelectDayHeader?.(dk)}
                  className={cn(
                    "border-border flex flex-col items-center justify-center border-r py-2 text-center transition-colors last:border-r-0",
                    onSelectDayHeader && "hover:bg-accent/40 cursor-pointer",
                    isToday && "bg-primary/8",
                  )}
                >
                  <span className="text-muted-foreground text-[11px] font-semibold uppercase">
                    {weekdayShort}
                  </span>
                  <span
                    className={cn(
                      "mt-0.5 inline-flex h-7 items-center justify-center rounded-full px-2 text-sm font-bold",
                      isToday ? "bg-primary text-primary-foreground" : "text-foreground",
                    )}
                  >
                    {dayNumber} {!isMultiDay && monthShort}
                  </span>
                </button>
              );
            })}
          </div>

          {/* All-day / Payment Dues Strip */}
          {hasAnyAllDay && (
            <div
              className="border-border bg-muted/15 grid border-b"
              style={{ gridTemplateColumns: `64px repeat(${dateKeys.length}, minmax(0, 1fr))` }}
            >
              <div className="border-border text-muted-foreground flex items-center justify-center border-r px-1 py-1.5 text-[10px] font-medium">
                Due
              </div>
              {dateKeys.map((dk) => {
                const allDayItems = (itemsByDate.get(dk) ?? []).filter((i) => i.allDay);
                return (
                  <div
                    key={dk}
                    className="border-border flex flex-col gap-1 border-r p-1 last:border-r-0"
                  >
                    {allDayItems.map((item) => (
                      <EventPill
                        key={item.uid}
                        item={item}
                        readOnly={readOnly}
                        canModifyItem={canModifyItem}
                        onClick={onItemClick}
                        onDragStartItem={setDraggedItem}
                        onDragEndItem={() => {
                          setDraggedItem(null);
                          setHoverSlot(null);
                        }}
                      />
                    ))}
                  </div>
                );
              })}
            </div>
          )}

          {/* Scrollable 24h Time Grid */}
          <div ref={scrollRef} className="max-h-[640px] overflow-y-auto">
            <div
              className="relative grid"
              style={{
                gridTemplateColumns: `64px repeat(${dateKeys.length}, minmax(0, 1fr))`,
                height: `${24 * HOUR_HEIGHT_PX}px`,
              }}
            >
              {/* Left Hour Axis */}
              <div className="border-border bg-muted/10 relative border-r select-none">
                {HOURS.map((hour) => (
                  <div
                    key={hour}
                    style={{ height: `${HOUR_HEIGHT_PX}px` }}
                    className="text-muted-foreground relative border-b border-border/50 pr-2 text-right text-[10px] font-medium"
                  >
                    <span className="-top-2 relative">{hour === 0 ? "" : formatHourAxis(hour)}</span>
                  </div>
                ))}
              </div>

              {/* Day Columns */}
              {dateKeys.map((dk) => {
                const dayItems = itemsByDate.get(dk) ?? [];
                const laidOut = layoutDayTimedItems(dayItems);
                const isToday = dk === todayDateKey;
                const nowTopPx = (nowMinutes / 60) * HOUR_HEIGHT_PX;

                return (
                  <div
                    key={dk}
                    className={cn(
                      "border-border relative border-r last:border-r-0",
                      isToday && "bg-primary/[0.025]",
                    )}
                  >
                    {/* Hourly Click / Drop Slots */}
                    {HOURS.map((hour) => {
                      const isHovered =
                        hoverSlot?.dateKey === dk && hoverSlot?.hour === hour;
                      return (
                        <div
                          key={hour}
                          style={{ height: `${HOUR_HEIGHT_PX}px` }}
                          onClick={() => {
                            if (!readOnly) onSlotClick(dk, hour * 60);
                          }}
                          onDragOver={(e) => {
                            if (!draggedItem || readOnly) return;
                            e.preventDefault();
                            e.dataTransfer.dropEffect = "move";
                            if (hoverSlot?.dateKey !== dk || hoverSlot?.hour !== hour) {
                              setHoverSlot({ dateKey: dk, hour });
                            }
                          }}
                          onDragLeave={() => {
                            setHoverSlot((prev) =>
                              prev?.dateKey === dk && prev?.hour === hour ? null : prev,
                            );
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            setHoverSlot(null);
                            if (
                              draggedItem &&
                              (draggedItem.dateKey !== dk ||
                                draggedItem.startMinutes !== hour * 60)
                            ) {
                              onDropMove(draggedItem, dk, hour * 60);
                            }
                            setDraggedItem(null);
                          }}
                          className={cn(
                            "border-border/60 group/slot relative border-b transition-colors",
                            !readOnly && "cursor-pointer hover:bg-accent/25",
                            isHovered && "bg-primary/15 ring-1 ring-inset ring-primary/60",
                          )}
                        >
                          {!readOnly && (
                            <span className="text-muted-foreground/70 pointer-events-none absolute top-1 right-1.5 hidden text-[10px] font-medium group-hover/slot:inline-flex items-center gap-0.5">
                              <Plus className="h-3 w-3" /> {formatHourAxis(hour)}
                            </span>
                          )}
                        </div>
                      );
                    })}

                    {/* Current Time Line */}
                    {isToday && (
                      <div
                        className="pointer-events-none absolute right-0 left-0 z-20 flex items-center"
                        style={{ top: `${nowTopPx}px` }}
                      >
                        <span className="-ml-1.5 h-2.5 w-2.5 rounded-full bg-red-500 shadow-xs" />
                        <span className="h-[1.5px] flex-1 bg-red-500" />
                      </div>
                    )}

                    {/* Positioned Event Blocks */}
                    {laidOut.map(({ item, startMinutes, endMinutes, column, totalColumns }) => {
                      const topPx = (startMinutes / 60) * HOUR_HEIGHT_PX;
                      const heightPx = Math.max(
                        26,
                        ((endMinutes - startMinutes) / 60) * HOUR_HEIGHT_PX - 2,
                      );
                      const widthPct = 100 / totalColumns;
                      const leftPct = column * widthPct;
                      const draggable = canDragItem(item, readOnly, canModifyItem);

                      return (
                        <button
                          key={item.uid}
                          type="button"
                          draggable={draggable}
                          onDragStart={(e) => {
                            if (!draggable) return;
                            e.stopPropagation();
                            e.dataTransfer.setData("text/plain", item.uid);
                            e.dataTransfer.effectAllowed = "move";
                            setDraggedItem(item);
                          }}
                          onDragEnd={() => {
                            setDraggedItem(null);
                            setHoverSlot(null);
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            onItemClick(item);
                          }}
                          style={{
                            top: `${topPx + 1}px`,
                            height: `${heightPx}px`,
                            left: `calc(${leftPct}% + 2px)`,
                            width: `calc(${widthPct}% - 4px)`,
                          }}
                          className={cn(
                            "absolute z-10 flex flex-col overflow-hidden rounded-md border px-2 py-1 text-left shadow-xs transition-all cursor-pointer",
                            KIND_CHIP_CLASSES[item.kind],
                            item.isOverdue && "border-l-2 border-l-red-500",
                            item.isTerminal && "opacity-60 line-through",
                            draggable && "active:cursor-grabbing",
                          )}
                        >
                          <div className="flex items-center gap-1 text-[11px] font-semibold leading-tight">
                            <span className="truncate flex-1">{item.title}</span>
                          </div>
                          {heightPx >= 40 && (
                            <span className="truncate text-[10px] opacity-85">
                              {formatMinutes12h(startMinutes)}
                              {item.subtitle ? ` · ${item.subtitle}` : ""}
                            </span>
                          )}
                          {!isMultiDay && heightPx >= 56 && item.rawEvent?.location && (
                            <span className="mt-0.5 inline-flex items-center gap-1 truncate text-[10px] opacity-80">
                              <MapPin className="h-2.5 w-2.5 shrink-0" />
                              {item.rawEvent.location}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                                 AGENDA VIEW                                */
/* -------------------------------------------------------------------------- */

function AgendaItemList({
  items,
  onItemClick,
}: {
  items: CalendarItem[];
  onItemClick: (item: CalendarItem) => void;
}) {
  return (
    <ul className="divide-border divide-y">
      {items.map((item) => (
        <li key={item.uid}>
          <button
            type="button"
            onClick={() => onItemClick(item)}
            className={cn(
              "hover:bg-accent/40 grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-left transition-colors sm:px-5 cursor-pointer",
              item.isOverdue && "border-l-2 border-l-red-500",
            )}
          >
            <span
              className={cn(
                "rounded-full border px-2.5 py-0.5 text-[11px] font-medium shrink-0",
                KIND_CHIP_CLASSES[item.kind],
              )}
            >
              {item.kind}
            </span>
            <div className="min-w-0">
              <p
                className={cn(
                  "truncate text-sm font-medium text-foreground",
                  item.isTerminal && "text-muted-foreground line-through",
                )}
              >
                {item.title}
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {item.subtitle && <span className="truncate">{item.subtitle}</span>}
                {item.isOverdue && (
                  <span className="inline-flex items-center gap-0.5 font-medium text-red-600 dark:text-red-400">
                    <AlertTriangle className="h-3 w-3" /> Overdue
                  </span>
                )}
                {item.isTerminal && (
                  <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-3 w-3" /> {item.status}
                  </span>
                )}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <StatusBadge label={item.status} className="hidden sm:inline-flex" />
              <span className="text-muted-foreground text-xs font-medium tabular-nums">
                {item.allDay ? "Due" : formatMinutes12h(item.startMinutes)}
              </span>
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function AgendaCalendarView({
  dateKeys,
  itemsByDate,
  timeZone,
  readOnly,
  onItemClick,
  onSlotClick,
}: {
  dateKeys: string[];
  itemsByDate: Map<string, CalendarItem[]>;
  timeZone: string;
  readOnly: boolean;
  onItemClick: (item: CalendarItem) => void;
  onSlotClick: (dateKey: string, minutes: number) => void;
}) {
  const nonEmptyDays = dateKeys.filter((dk) => (itemsByDate.get(dk)?.length ?? 0) > 0);

  if (nonEmptyDays.length === 0) {
    return (
      <SectionCard>
        <div className="flex flex-col items-center justify-center gap-2 py-10 text-center text-sm text-muted-foreground">
          <CalendarClock className="text-muted-foreground/60 h-9 w-9" />
          <p>Nothing scheduled in this date range.</p>
          {!readOnly && dateKeys[0] && (
            <button
              type="button"
              onClick={() => onSlotClick(dateKeys[0]!, 10 * 60)}
              className="bg-primary text-primary-foreground mt-1 inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Schedule something
            </button>
          )}
        </div>
      </SectionCard>
    );
  }

  return (
    <div className="space-y-4">
      {nonEmptyDays.map((dk) => {
        const items = itemsByDate.get(dk) ?? [];
        const label = formatDate(`${dk}T00:00:00Z`, "UTC");
        const { weekdayShort } = formatDayCellHeading(dk);
        return (
          <SectionCard
            key={dk}
            title={`${weekdayShort}, ${label}`}
            description={`${items.length} item(s) · ${timeZone}`}
            action={
              !readOnly ? (
                <button
                  type="button"
                  onClick={() => onSlotClick(dk, 10 * 60)}
                  className="border-border hover:bg-accent inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
              ) : undefined
            }
            bodyClassName="p-0"
          >
            <AgendaItemList items={items} onItemClick={onItemClick} />
          </SectionCard>
        );
      })}
    </div>
  );
}
