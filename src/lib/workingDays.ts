import {
  AT_RISK_WINDOW_WORKING_DAYS,
  SERVICE_TARGET_DAYS,
  type OrderStage,
  type ServiceType,
} from "./config";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Parse a YYYY-MM-DD string into a UTC midnight Date without local timezone shift. */
export function parseUtcDate(dateStr: string): Date {
  if (!DATE_RE.test(dateStr)) {
    throw new Error(`Invalid date format (expected YYYY-MM-DD): "${dateStr}"`);
  }
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    throw new Error(`Invalid calendar date: "${dateStr}"`);
  }
  return date;
}

/** Format a UTC Date back to YYYY-MM-DD. */
export function formatUtcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** True for Monday (1) through Friday (5) in UTC. Public holidays are ignored per spec. */
export function isWorkingDay(date: Date): boolean {
  const day = date.getUTCDay();
  return day !== 0 && day !== 6;
}

/**
 * Add N working days (Mon–Fri) to startDateStr.
 * Day 1 is the first working day strictly AFTER startDateStr.
 * Example: start = Saturday 2027-01-02, workingDays = 1 -> Monday 2027-01-04.
 */
export function addWorkingDays(startDateStr: string, workingDays: number): string {
  if (!Number.isInteger(workingDays) || workingDays < 0) {
    throw new Error(`workingDays must be a non-negative integer, got ${workingDays}`);
  }
  const cursor = parseUtcDate(startDateStr);
  let counted = 0;

  while (counted < workingDays) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    if (isWorkingDay(cursor)) {
      counted += 1;
    }
  }

  return formatUtcDate(cursor);
}

/**
 * Signed count of working days (Mon–Fri) between fromDateStr and toDateStr.
 * Positive when toDateStr > fromDateStr, negative when toDateStr < fromDateStr, 0 when equal.
 * Example: Fri 2027-01-08 -> Mon 2027-01-11 = +1 working day.
 */
export function workingDaysBetween(fromDateStr: string, toDateStr: string): number {
  if (fromDateStr === toDateStr) return 0;

  const isForward = fromDateStr < toDateStr;
  const cursor = parseUtcDate(isForward ? fromDateStr : toDateStr);
  const end = parseUtcDate(isForward ? toDateStr : fromDateStr);
  let count = 0;

  while (cursor < end) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    if (isWorkingDay(cursor)) {
      count += 1;
    }
  }

  return isForward ? count : -count;
}

export interface OrderTimingInput {
  service: ServiceType;
  receivedOn: string;
  stage: OrderStage;
  stageSince: string;
  neededBy: string | null;
}

export interface ComputedOrderStatus {
  dueDate: string;
  isLate: boolean;
  isAtRisk: boolean;
  /** Signed working days from today to dueDate (negative means overdue). */
  daysUntilDue: number;
  /** Working days spent in current stage (clamped to >= 0). */
  daysInCurrentStage: number;
  /** True when the customer asked for a date earlier than the standard SLA due date. */
  neededByConflict: boolean;
}

/**
 * Compute SLA due date, Late/At Risk flags, and timing metrics for an order.
 *
 * Design decisions:
 * - Delivered orders are NEVER marked Late or At Risk (even if delivered after dueDate).
 * - On-hold orders keep their SLA clock anchored to receivedOn so stale holds stay visible.
 */
export function computeOrderStatus(
  order: OrderTimingInput,
  todayStr: string,
): ComputedOrderStatus {
  const targetDays = SERVICE_TARGET_DAYS[order.service];
  if (targetDays === undefined) {
    throw new Error(`Unknown service type: "${order.service}"`);
  }

  const dueDate = addWorkingDays(order.receivedOn, targetDays);
  const daysUntilDue = workingDaysBetween(todayStr, dueDate);
  const rawStageAge = workingDaysBetween(order.stageSince, todayStr);
  const daysInCurrentStage = Math.max(0, rawStageAge);

  const isDelivered = order.stage === "DELIVERED";
  const isLate = !isDelivered && todayStr > dueDate;
  const isAtRisk =
    !isDelivered && !isLate && daysUntilDue <= AT_RISK_WINDOW_WORKING_DAYS;
  const neededByConflict =
    !isDelivered && order.neededBy !== null && order.neededBy < dueDate;

  return {
    dueDate,
    isLate,
    isAtRisk,
    daysUntilDue,
    daysInCurrentStage,
    neededByConflict,
  };
}

/** Format YYYY-MM-DD as a friendly date string in UTC (e.g. "Mon, 11 Jan 2027"). */
export function formatDisplayDate(dateStr: string): string {
  const date = parseUtcDate(dateStr);
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}
