/**
 * Single source of truth for PaperTrail business configuration.
 * Change TODAY here (or via PAPERTRAIL_TODAY env var) to re-evaluate
 * all due dates, Late/At Risk flags, and triage rankings.
 */
export const TODAY = process.env.PAPERTRAIL_TODAY ?? "2027-01-11";

export const SERVICE_TARGET_DAYS = {
  POLICE_CERT: 10,
  APOSTILLE: 7,
  FINGERPRINT: 3,
} as const;

export type ServiceType = keyof typeof SERVICE_TARGET_DAYS;

export const SERVICE_LABELS: Record<ServiceType, string> = {
  POLICE_CERT: "Police Certificate",
  APOSTILLE: "Apostille & Legalization",
  FINGERPRINT: "Fingerprinting",
};

export const STAGE_ORDER = [
  "RECEIVED",
  "DOCS_CHECKED",
  "SUBMITTED",
  "ISSUED",
  "DELIVERED",
] as const;

export type ActiveStage = (typeof STAGE_ORDER)[number];
export type OrderStage = ActiveStage | "ON_HOLD";

export const ALL_STAGES: readonly OrderStage[] = [...STAGE_ORDER, "ON_HOLD"];

export const STAGE_LABELS: Record<OrderStage, string> = {
  RECEIVED: "Received",
  DOCS_CHECKED: "Documents Checked",
  SUBMITTED: "Submitted",
  ISSUED: "Issued",
  DELIVERED: "Delivered",
  ON_HOLD: "On Hold",
};

/** Orders due today or within this many working days are marked "At Risk". */
export const AT_RISK_WINDOW_WORKING_DAYS = 2;

/** Stale threshold (working days in current stage) for follow-up surfacing in triage. */
export const STALE_STAGE_WORKING_DAYS = 5;

export function isServiceType(value: string): value is ServiceType {
  return value in SERVICE_TARGET_DAYS;
}

export function isActiveStage(value: string): value is ActiveStage {
  return (STAGE_ORDER as readonly string[]).includes(value);
}

export function isOrderStage(value: string): value is OrderStage {
  return (ALL_STAGES as readonly string[]).includes(value);
}
