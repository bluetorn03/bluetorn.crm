import type { CalendarEvent, Invoice, Lead, Task } from "./db-types.ts";
import { IST_TIMEZONE, normalizeTimeZone, parseDbUtcTimestamp } from "./format.ts";

export type CalendarViewMode = "Month" | "Week" | "Day" | "Agenda";
export type CalendarItemKind = "Visit" | "Follow-up" | "Task" | "Payment";

export interface CalendarItem {
  uid: string;
  sourceId: string;
  kind: CalendarItemKind;
  title: string;
  subtitle?: string | undefined;
  at: string;
  endAt?: string | null | undefined;
  allDay: boolean;
  status: string;
  isTerminal: boolean;
  isOverdue: boolean;
  dateKey: string;
  startMinutes: number;
  durationMinutes: number;
  assignedTo?: string | null | undefined;
  createdBy?: string | null | undefined;
  leadId?: string | null | undefined;
  customerId?: string | null | undefined;
  propertyId?: string | null | undefined;
  linkUrl?: string | undefined;
  rawEvent?: CalendarEvent | undefined;
  rawTask?: Task | undefined;
  rawLead?: Lead | undefined;
  rawInvoice?: Invoice | undefined;
}

export interface ZonedWallParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  dateKey: string;
}

export interface PositionedCalendarItem {
  item: CalendarItem;
  startMinutes: number;
  endMinutes: number;
  column: number;
  totalColumns: number;
}

const pad2 = (n: number): string => String(n).padStart(2, "0");

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getPartsFormatter(tz: string): Intl.DateTimeFormat {
  let fmt = formatterCache.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    formatterCache.set(tz, fmt);
  }
  return fmt;
}

/**
 * Extracts wall-clock date & time components in the target IANA timezone.
 */
export function getZonedWallParts(
  dateInput: Date | string | number,
  timeZone?: string | null,
): ZonedWallParts {
  const tz = normalizeTimeZone(timeZone || IST_TIMEZONE, IST_TIMEZONE);
  const d = parseDbUtcTimestamp(dateInput) ?? new Date();
  const parts = getPartsFormatter(tz).formatToParts(d);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);

  const year = get("year");
  const month = get("month");
  const day = get("day");
  const rawHour = get("hour");
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = get("minute");

  return {
    year,
    month,
    day,
    hour,
    minute,
    dateKey: `${year}-${pad2(month)}-${pad2(day)}`,
  };
}

/**
 * Extracts canonical YYYY-MM-DD from a pure SQL DATE column without negative-timezone drift.
 */
export function getUtcDateKey(dateInput: string | Date | number): string | null {
  if (typeof dateInput === "string") {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(dateInput.trim());
    if (m?.[1]) return m[1];
  }
  const d = parseDbUtcTimestamp(dateInput);
  if (!d) return null;
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/**
 * Converts a workspace-timezone wall-clock dateKey ("YYYY-MM-DD") and time into a UTC ISO string.
 */
export function zonedWallTimeToUtcIso(
  dateKey: string,
  hour: number,
  minute: number,
  timeZone?: string | null,
): string {
  const tz = normalizeTimeZone(timeZone || IST_TIMEZONE, IST_TIMEZONE);
  const [y = 1970, m = 1, d = 1] = dateKey.split("-").map(Number);
  const targetUtcGuess = Date.UTC(y, m - 1, d, hour, minute, 0, 0);

  let candidate = targetUtcGuess;
  for (let i = 0; i < 2; i++) {
    const actual = getZonedWallParts(new Date(candidate), tz);
    const actualAsUtc = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      0,
      0,
    );
    candidate += targetUtcGuess - actualAsUtc;
  }
  return new Date(candidate).toISOString();
}

export function getTodayDateKey(timeZone?: string | null, now = new Date()): string {
  return getZonedWallParts(now, timeZone).dateKey;
}

export function dateKeyToUtcDate(dateKey: string): Date {
  const [y = 1970, m = 1, d = 1] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0, 0));
}

export function utcDateToDateKey(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const d = dateKeyToUtcDate(dateKey);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return utcDateToDateKey(d);
}

/**
 * Computes full calendar days overdue from two canonical YYYY-MM-DD dateKeys.
 */
export function getOverdueDaysFromDateKeys(itemDateKey: string, todayDateKey: string): number {
  if (!itemDateKey || !todayDateKey || itemDateKey >= todayDateKey) return 0;
  const itemUtc = dateKeyToUtcDate(itemDateKey).getTime();
  const todayUtc = dateKeyToUtcDate(todayDateKey).getTime();
  return Math.max(0, Math.round((todayUtc - itemUtc) / 86400000));
}

export function addMonthsToDateKey(dateKey: string, deltaMonths: number): string {
  const [y = 1970, m = 1, day = 1] = dateKey.split("-").map(Number);
  const targetMonthIndex = m - 1 + deltaMonths;
  const probe = new Date(Date.UTC(y, targetMonthIndex, 1, 12, 0, 0, 0));
  const lastDayOfTargetMonth = new Date(
    Date.UTC(probe.getUTCFullYear(), probe.getUTCMonth() + 1, 0, 12, 0, 0, 0),
  ).getUTCDate();
  probe.setUTCDate(Math.min(day, lastDayOfTargetMonth));
  return utcDateToDateKey(probe);
}

/**
 * Generates a Sunday-through-Saturday month matrix (35 or 42 days) for the month of anchorDateKey.
 */
export function getMonthGridDateKeys(anchorDateKey: string): string[] {
  const [y = 1970, m = 1] = anchorDateKey.split("-").map(Number);
  const firstOfMonth = new Date(Date.UTC(y, m - 1, 1, 12, 0, 0, 0));
  const lastOfMonth = new Date(Date.UTC(y, m, 0, 12, 0, 0, 0));

  const startOffset = firstOfMonth.getUTCDay(); // 0 = Sun .. 6 = Sat
  const totalDaysInMonth = lastOfMonth.getUTCDate();
  const totalCells = startOffset + totalDaysInMonth > 35 ? 42 : 35;

  const gridStart = addDaysToDateKey(`${y}-${pad2(m)}-01`, -startOffset);
  const keys: string[] = [];
  for (let i = 0; i < totalCells; i++) {
    keys.push(addDaysToDateKey(gridStart, i));
  }
  return keys;
}

/**
 * Generates the 7 Sunday-through-Saturday dateKeys containing anchorDateKey.
 */
export function getWeekGridDateKeys(anchorDateKey: string): string[] {
  const d = dateKeyToUtcDate(anchorDateKey);
  const weekday = d.getUTCDay();
  const weekStart = addDaysToDateKey(anchorDateKey, -weekday);
  return Array.from({ length: 7 }, (_, i) => addDaysToDateKey(weekStart, i));
}

export function stepAnchorDateKey(
  anchorDateKey: string,
  view: CalendarViewMode,
  direction: -1 | 1,
): string {
  if (view === "Month") return addMonthsToDateKey(anchorDateKey, direction);
  if (view === "Week" || view === "Agenda") return addDaysToDateKey(anchorDateKey, direction * 7);
  return addDaysToDateKey(anchorDateKey, direction);
}

export function formatCalendarPeriodTitle(
  anchorDateKey: string,
  view: CalendarViewMode,
): string {
  const anchor = dateKeyToUtcDate(anchorDateKey);
  if (view === "Month") {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      month: "long",
      year: "numeric",
    }).format(anchor);
  }
  if (view === "Week" || view === "Agenda") {
    const week = getWeekGridDateKeys(anchorDateKey);
    const startDate = dateKeyToUtcDate(week[0]!);
    const endDate = dateKeyToUtcDate(week[6]!);
    const sameMonth = startDate.getUTCMonth() === endDate.getUTCMonth();
    const sameYear = startDate.getUTCFullYear() === endDate.getUTCFullYear();
    const startFmt = new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      month: "short",
      day: "numeric",
      ...(sameYear ? {} : { year: "numeric" }),
    }).format(startDate);
    const endFmt = new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      ...(sameMonth ? {} : { month: "short" }),
      day: "numeric",
      year: "numeric",
    }).format(endDate);
    return `${startFmt} – ${endFmt}`;
  }
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(anchor);
}

export function formatDayCellHeading(dateKey: string): {
  weekdayShort: string;
  dayNumber: number;
  monthShort: string;
} {
  const d = dateKeyToUtcDate(dateKey);
  return {
    weekdayShort: new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      weekday: "short",
    }).format(d),
    dayNumber: d.getUTCDate(),
    monthShort: new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      month: "short",
    }).format(d),
  };
}

export function formatMinutes12h(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.round(totalMinutes)));
  const h24 = Math.floor(clamped / 60);
  const m = clamped % 60;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${pad2(m)} ${period}`;
}

/**
 * Builds unified CalendarItem entries from workspace events, leads, tasks, and invoices.
 */
export function buildCalendarItems(params: {
  events: CalendarEvent[];
  leads: Lead[];
  tasks: Task[];
  invoices: Invoice[];
  timeZone?: string | null;
  includeCompleted?: boolean;
  now?: Date;
}): CalendarItem[] {
  const {
    events,
    leads,
    tasks,
    invoices,
    timeZone,
    includeCompleted = false,
    now = new Date(),
  } = params;
  const tz = normalizeTimeZone(timeZone || IST_TIMEZONE, IST_TIMEZONE);
  const todayKey = getTodayDateKey(tz, now);
  const items: CalendarItem[] = [];

  for (const ev of events) {
    const start = parseDbUtcTimestamp(ev.start_at);
    if (!start) continue;
    const end = ev.end_at ? parseDbUtcTimestamp(ev.end_at) : null;
    const parts = getZonedWallParts(start, tz);
    const isTerminal = ev.status === "Completed" || ev.status === "Cancelled" || ev.status === "No Show";
    if (!includeCompleted && isTerminal) continue;

    let duration = 60;
    if (end && end.getTime() > start.getTime()) {
      duration = Math.max(30, Math.min(720, Math.round((end.getTime() - start.getTime()) / 60000)));
    }

    items.push({
      uid: `Visit:${ev.id}`,
      sourceId: ev.id,
      kind: "Visit",
      title: ev.title,
      subtitle: ev.location || ev.type || "Visit",
      at: start.toISOString(),
      endAt: end ? end.toISOString() : null,
      allDay: false,
      status: ev.status || "Scheduled",
      isTerminal,
      isOverdue: !isTerminal && parts.dateKey < todayKey,
      dateKey: parts.dateKey,
      startMinutes: parts.hour * 60 + parts.minute,
      durationMinutes: duration,
      assignedTo: ev.assigned_to,
      createdBy: ev.created_by,
      leadId: ev.lead_id,
      customerId: ev.customer_id,
      propertyId: ev.property_id,
      linkUrl: ev.lead_id
        ? `/app/leads/${ev.lead_id}`
        : ev.customer_id
          ? `/app/customers/${ev.customer_id}`
          : ev.property_id
            ? `/app/properties/${ev.property_id}`
            : undefined,
      rawEvent: ev,
    });
  }

  for (const lead of leads) {
    if (!lead.next_follow_up) continue;
    if (lead.status === "Won" || lead.status === "Lost") continue;
    const at = parseDbUtcTimestamp(lead.next_follow_up);
    if (!at) continue;
    const parts = getZonedWallParts(at, tz);

    items.push({
      uid: `Follow-up:${lead.id}`,
      sourceId: lead.id,
      kind: "Follow-up",
      title: lead.name,
      subtitle: lead.phone ? `Follow-up · ${lead.phone}` : `Follow-up · ${lead.status}`,
      at: at.toISOString(),
      allDay: false,
      status: "Scheduled",
      isTerminal: false,
      isOverdue: parts.dateKey < todayKey,
      dateKey: parts.dateKey,
      startMinutes: parts.hour * 60 + parts.minute,
      durationMinutes: 30,
      assignedTo: lead.assigned_to,
      createdBy: lead.created_by,
      leadId: lead.id,
      customerId: lead.customer_id,
      propertyId: lead.property_id,
      linkUrl: `/app/leads/${lead.id}`,
      rawLead: lead,
    });
  }

  for (const task of tasks) {
    if (!task.due_at) continue;
    const isTerminal = task.status === "Completed" || task.status === "Cancelled";
    if (!includeCompleted && isTerminal) continue;
    const at = parseDbUtcTimestamp(task.due_at);
    if (!at) continue;
    const parts = getZonedWallParts(at, tz);

    items.push({
      uid: `Task:${task.id}`,
      sourceId: task.id,
      kind: "Task",
      title: task.title,
      subtitle: `${task.priority} priority`,
      at: at.toISOString(),
      allDay: false,
      status: task.status,
      isTerminal,
      isOverdue: !isTerminal && parts.dateKey < todayKey,
      dateKey: parts.dateKey,
      startMinutes: parts.hour * 60 + parts.minute,
      durationMinutes: 30,
      assignedTo: task.assigned_to,
      createdBy: task.created_by,
      leadId: task.lead_id,
      customerId: task.customer_id,
      propertyId: task.property_id,
      linkUrl: task.lead_id
        ? `/app/leads/${task.lead_id}`
        : task.customer_id
          ? `/app/customers/${task.customer_id}`
          : "/app/tasks",
      rawTask: task,
    });
  }

  for (const inv of invoices) {
    if (!inv.due_date) continue;
    const isTerminal = inv.status === "Paid" || inv.status === "Cancelled";
    if (!includeCompleted && isTerminal) continue;
    const dateKey = getUtcDateKey(inv.due_date);
    if (!dateKey) continue;

    items.push({
      uid: `Payment:${inv.id}`,
      sourceId: inv.id,
      kind: "Payment",
      title: `Invoice #${inv.invoice_number}`,
      subtitle: inv.customer_name || "Payment Due",
      at: `${dateKey}T00:00:00.000Z`,
      allDay: true,
      status: inv.status,
      isTerminal,
      isOverdue: !isTerminal && dateKey < todayKey,
      dateKey,
      startMinutes: 0,
      durationMinutes: 30,
      assignedTo: inv.assigned_to,
      createdBy: inv.created_by,
      leadId: inv.lead_id,
      customerId: inv.customer_id,
      propertyId: inv.property_id,
      linkUrl: `/app/finance/invoices/${inv.id}`,
      rawInvoice: inv,
    });
  }

  items.sort((a, b) => {
    if (a.dateKey !== b.dateKey) return a.dateKey.localeCompare(b.dateKey);
    if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
    if (a.startMinutes !== b.startMinutes) return a.startMinutes - b.startMinutes;
    return a.title.localeCompare(b.title);
  });

  return items;
}

/**
 * Assigns non-overlapping columns for timed items rendered inside a single day column.
 */
export function layoutDayTimedItems(dayItems: CalendarItem[]): PositionedCalendarItem[] {
  const timed = dayItems
    .filter((i) => !i.allDay)
    .map((item) => {
      const start = Math.max(0, Math.min(1410, item.startMinutes));
      const end = Math.min(1440, Math.max(start + 25, start + item.durationMinutes));
      return { item, start, end };
    })
    .sort((a, b) => a.start - b.start || a.end - b.end);

  if (timed.length === 0) return [];

  const result: PositionedCalendarItem[] = [];
  let cluster: Array<{ item: CalendarItem; start: number; end: number; col: number }> = [];
  let clusterMaxEnd = -1;

  const flushCluster = () => {
    if (cluster.length === 0) return;
    const totalCols = Math.max(...cluster.map((c) => c.col)) + 1;
    for (const c of cluster) {
      result.push({
        item: c.item,
        startMinutes: c.start,
        endMinutes: c.end,
        column: c.col,
        totalColumns: totalCols,
      });
    }
    cluster = [];
    clusterMaxEnd = -1;
  };

  let colEnds: number[] = [];

  for (const entry of timed) {
    if (cluster.length > 0 && entry.start >= clusterMaxEnd) {
      flushCluster();
      colEnds = [];
    }

    let assignedCol = colEnds.findIndex((endTime) => endTime <= entry.start);
    if (assignedCol === -1) {
      assignedCol = colEnds.length;
      colEnds.push(entry.end);
    } else {
      colEnds[assignedCol] = entry.end;
    }

    cluster.push({ ...entry, col: assignedCol });
    if (entry.end > clusterMaxEnd) clusterMaxEnd = entry.end;
  }

  flushCluster();
  return result;
}

/**
 * Computes rescheduled UTC ISO start/end timestamps when moving an item to a target date (and optional time).
 */
export function computeRescheduledTimestamps(params: {
  item: CalendarItem;
  targetDateKey: string;
  targetStartMinutes?: number | undefined;
  timeZone?: string | null;
}): { startAt: string; endAt: string | null } {
  const { item, targetDateKey, targetStartMinutes, timeZone } = params;
  const minutes = targetStartMinutes ?? item.startMinutes;
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  const startAt = zonedWallTimeToUtcIso(targetDateKey, hour, minute, timeZone);

  if (!item.endAt) {
    return { startAt, endAt: null };
  }

  const origStart = parseDbUtcTimestamp(item.at);
  const origEnd = parseDbUtcTimestamp(item.endAt);
  if (!origStart || !origEnd || origEnd.getTime() <= origStart.getTime()) {
    return { startAt, endAt: null };
  }

  const diffMs = origEnd.getTime() - origStart.getTime();
  const nextEnd = new Date(new Date(startAt).getTime() + diffMs);
  return { startAt, endAt: nextEnd.toISOString() };
}
