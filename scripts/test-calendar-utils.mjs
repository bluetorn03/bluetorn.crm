/**
 * BLUETORN CRM — Calendar Utilities Unit Verification
 *
 * Verifies workspace-timezone wall-clock conversion, Month/Week/Day grid math,
 * unified item mapping, interval overlap lane layout, and drag-reschedule math.
 */
import assert from "node:assert";
import {
  addDaysToDateKey,
  addMonthsToDateKey,
  buildCalendarItems,
  computeRescheduledTimestamps,
  formatCalendarPeriodTitle,
  getMonthGridDateKeys,
  getOverdueDaysFromDateKeys,
  getUtcDateKey,
  getWeekGridDateKeys,
  getZonedWallParts,
  layoutDayTimedItems,
  stepAnchorDateKey,
  zonedWallTimeToUtcIso,
} from "../src/lib/calendar-utils.ts";

console.log("==================================================");
console.log("📅 TEST: CALENDAR UTILITIES & LAYOUT ENGINE");
console.log("==================================================");

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ ${name}:`, err.stack || err.message);
    failed++;
  }
}

test("1. getZonedWallParts converts UTC MySQL DATETIME accurately to IST", () => {
  const parts = getZonedWallParts("2026-11-30 04:30:00", "Asia/Kolkata");
  assert.strictEqual(parts.dateKey, "2026-11-30");
  assert.strictEqual(parts.hour, 10);
  assert.strictEqual(parts.minute, 0);

  // Midnight rollover check (UTC 20:00 on Nov 30 = IST 01:30 AM on Dec 01)
  const rollover = getZonedWallParts("2026-11-30 20:00:00", "Asia/Kolkata");
  assert.strictEqual(rollover.dateKey, "2026-12-01");
  assert.strictEqual(rollover.hour, 1);
  assert.strictEqual(rollover.minute, 30);
});

test("2. zonedWallTimeToUtcIso round-trips accurately across timezones", () => {
  const isoIst = zonedWallTimeToUtcIso("2026-12-05", 14, 30, "Asia/Kolkata");
  assert.strictEqual(isoIst, "2026-12-05T09:00:00.000Z");
  const back = getZonedWallParts(isoIst, "Asia/Kolkata");
  assert.strictEqual(back.dateKey, "2026-12-05");
  assert.strictEqual(back.hour, 14);
  assert.strictEqual(back.minute, 30);

  // DST-aware timezone check (America/New_York winter UTC-5 vs summer UTC-4)
  const nyWinter = zonedWallTimeToUtcIso("2026-01-15", 9, 0, "America/New_York");
  assert.strictEqual(nyWinter, "2026-01-15T14:00:00.000Z");
  const nySummer = zonedWallTimeToUtcIso("2026-07-15", 9, 0, "America/New_York");
  assert.strictEqual(nySummer, "2026-07-15T13:00:00.000Z");
});

test("3. Month & Week grid generators produce exact Sun-Sat cells", () => {
  // Nov 2026 starts on Sunday Nov 1 and has 30 days -> 35 cells
  const novGrid = getMonthGridDateKeys("2026-11-30");
  assert.strictEqual(novGrid.length, 35);
  assert.strictEqual(novGrid[0], "2026-11-01");
  assert.strictEqual(novGrid[34], "2026-12-05");

  // Aug 2026 starts on Saturday Aug 1 and has 31 days -> needs 42 cells
  const augGrid = getMonthGridDateKeys("2026-08-15");
  assert.strictEqual(augGrid.length, 42);
  assert.strictEqual(augGrid[0], "2026-07-26");
  assert.strictEqual(augGrid[41], "2026-09-05");

  const week = getWeekGridDateKeys("2026-11-30"); // Monday
  assert.strictEqual(week.length, 7);
  assert.strictEqual(week[0], "2026-11-29"); // Sunday
  assert.strictEqual(week[6], "2026-12-05"); // Saturday
});

test("4. Month/day arithmetic clamps month-ends and steps views", () => {
  assert.strictEqual(addMonthsToDateKey("2026-01-31", 1), "2026-02-28");
  assert.strictEqual(addDaysToDateKey("2026-11-30", 1), "2026-12-01");
  assert.strictEqual(stepAnchorDateKey("2026-11-30", "Month", 1), "2026-12-30");
  assert.strictEqual(stepAnchorDateKey("2026-11-30", "Week", -1), "2026-11-23");
  assert.strictEqual(stepAnchorDateKey("2026-11-30", "Day", 1), "2026-12-01");
  assert.strictEqual(formatCalendarPeriodTitle("2026-11-30", "Month"), "November 2026");
});

test("5. getUtcDateKey preserves DATE column without timezone drift", () => {
  assert.strictEqual(getUtcDateKey("2026-11-30"), "2026-11-30");
  assert.strictEqual(getUtcDateKey("2026-11-30T00:00:00.000Z"), "2026-11-30");
});

test("6. buildCalendarItems unifies Visits, Follow-ups, Tasks, and Payments", () => {
  const now = new Date("2026-11-30T09:00:00.000Z"); // 2026-11-30 14:30 IST
  const items = buildCalendarItems({
    now,
    timeZone: "Asia/Kolkata",
    includeCompleted: false,
    events: [
      {
        id: "e1",
        workspace_id: "w1",
        title: "Skyline Visit",
        type: "Site Visit",
        status: "Scheduled",
        start_at: "2026-11-30 05:30:00", // 11:00 IST
        end_at: "2026-11-30 06:30:00",
        location: "Bandra",
        notes: null,
        lead_id: "l1",
        customer_id: null,
        property_id: "p1",
        assigned_to: "u1",
        created_by: "u1",
        created_at: "2026-11-29 00:00:00",
        updated_at: "2026-11-29 00:00:00",
      },
      {
        id: "e2",
        workspace_id: "w1",
        title: "Done Visit",
        type: "Site Visit",
        status: "Completed",
        start_at: "2026-11-30 07:00:00",
        end_at: null,
        location: null,
        notes: null,
        lead_id: null,
        customer_id: null,
        property_id: null,
        assigned_to: null,
        created_by: null,
        created_at: "2026-11-29 00:00:00",
        updated_at: "2026-11-29 00:00:00",
      },
    ],
    leads: [
      {
        id: "l1",
        workspace_id: "w1",
        name: "Aarav",
        phone: "9999999999",
        email: null,
        source: "Meta Ads",
        campaign: null,
        external_id: null,
        status: "Interested",
        requirement: null,
        budget: 0,
        currency: "INR",
        score: 70,
        next_follow_up: "2026-11-28 04:30:00", // overdue by 2 days
        received_at: "2026-11-25 00:00:00",
        assigned_to: "u1",
        assigned_at: null,
        property_id: null,
        customer_id: null,
        notes: null,
        created_by: null,
        converted_at: null,
        created_at: "2026-11-25 00:00:00",
        updated_at: "2026-11-25 00:00:00",
      },
    ],
    tasks: [
      {
        id: "t1",
        workspace_id: "w1",
        title: "Send brochure",
        description: null,
        due_at: "2026-11-30 11:30:00", // 17:00 IST
        priority: "High",
        status: "Open",
        assigned_to: "u1",
        assigned_at: null,
        lead_id: "l1",
        customer_id: null,
        property_id: null,
        created_by: "u1",
        created_at: "2026-11-29 00:00:00",
        updated_at: "2026-11-29 00:00:00",
      },
    ],
    invoices: [
      {
        id: "inv1",
        workspace_id: "w1",
        invoice_number: "INV-2026-0001",
        customer_id: "c1",
        property_id: null,
        status: "Sent",
        issue_date: "2026-11-15",
        due_date: "2026-11-30",
        currency: "INR",
        tax_rate: 18,
        subtotal: 1000,
        tax_amount: 180,
        total: 1180,
        notes: null,
        created_by: null,
        created_at: "2026-11-15 00:00:00",
        updated_at: "2026-11-15 00:00:00",
        customer_name: "Meera",
      },
    ],
  });

  assert.strictEqual(items.length, 4); // e2 completed is excluded
  const fu = items.find((i) => i.uid === "Follow-up:l1");
  assert.ok(fu && fu.isOverdue === true && fu.dateKey === "2026-11-28");
  const ev = items.find((i) => i.uid === "Visit:e1");
  assert.ok(ev && ev.isOverdue === false && ev.startMinutes === 660 && ev.durationMinutes === 60);
  const pay = items.find((i) => i.uid === "Payment:inv1");
  assert.ok(pay && pay.allDay === true && pay.dateKey === "2026-11-30");
});

test("7. layoutDayTimedItems places overlapping items in separate columns", () => {
  const base = {
    sourceId: "x",
    kind: "Task",
    title: "Item",
    at: "2026-11-30T04:30:00.000Z",
    allDay: false,
    status: "Open",
    isTerminal: false,
    isOverdue: false,
    dateKey: "2026-11-30",
  };
  const laidOut = layoutDayTimedItems([
    { ...base, uid: "a", startMinutes: 600, durationMinutes: 60 },
    { ...base, uid: "b", startMinutes: 630, durationMinutes: 60 },
    { ...base, uid: "c", startMinutes: 720, durationMinutes: 30 },
  ]);
  assert.strictEqual(laidOut.length, 3);
  assert.strictEqual(laidOut[0].totalColumns, 2);
  assert.strictEqual(laidOut[1].totalColumns, 2);
  assert.notStrictEqual(laidOut[0].column, laidOut[1].column);
  assert.strictEqual(laidOut[2].totalColumns, 1);
  assert.strictEqual(laidOut[2].column, 0);
});

test("8. computeRescheduledTimestamps preserves duration and updates date/time", () => {
  const item = {
    uid: "Visit:e1",
    sourceId: "e1",
    kind: "Visit",
    title: "Visit",
    at: "2026-11-30T04:30:00.000Z", // 10:00 IST
    endAt: "2026-11-30T06:00:00.000Z", // 11:30 IST (90m)
    allDay: false,
    status: "Scheduled",
    isTerminal: false,
    isOverdue: false,
    dateKey: "2026-11-30",
    startMinutes: 600,
    durationMinutes: 90,
  };
  const movedDateOnly = computeRescheduledTimestamps({
    item,
    targetDateKey: "2026-12-03",
    timeZone: "Asia/Kolkata",
  });
  assert.strictEqual(movedDateOnly.startAt, "2026-12-03T04:30:00.000Z");
  assert.strictEqual(movedDateOnly.endAt, "2026-12-03T06:00:00.000Z");

  const movedSlot = computeRescheduledTimestamps({
    item,
    targetDateKey: "2026-12-03",
    targetStartMinutes: 15 * 60, // 3:00 PM IST
    timeZone: "Asia/Kolkata",
  });
  assert.strictEqual(movedSlot.startAt, "2026-12-03T09:30:00.000Z");
  assert.strictEqual(movedSlot.endAt, "2026-12-03T11:00:00.000Z");
});

test("9. getOverdueDaysFromDateKeys computes exact overdue days without local drift", () => {
  assert.strictEqual(getOverdueDaysFromDateKeys("2026-11-30", "2026-11-30"), 0);
  assert.strictEqual(getOverdueDaysFromDateKeys("2026-12-02", "2026-11-30"), 0);
  assert.strictEqual(getOverdueDaysFromDateKeys("2026-11-28", "2026-11-30"), 2);
});

console.log(`\nResult: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
