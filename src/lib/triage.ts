import {
  STALE_STAGE_WORKING_DAYS,
  type OrderStage,
  type ServiceType,
} from "./config";
import { computeOrderStatus, workingDaysBetween } from "./workingDays";

export interface TriageInputOrder {
  id: number;
  reference: string;
  service: ServiceType;
  receivedOn: string;
  stage: OrderStage;
  stageSince: string;
  neededBy: string | null;
  heldFrom: string | null;
  holdReason: string | null;
}

export type TriageCategory = "ACTIONABLE" | "FOLLOW_UP" | "WAIT";

export interface TriageEvaluation {
  rank: number;
  priorityScore: number;
  category: TriageCategory;
  reasons: string[];
}

export interface RankedOrder extends TriageInputOrder {
  triage: TriageEvaluation;
}

/**
 * Part 2: "I start at 9 am with 40 open orders and time to work on 10. Which 10 should I pick?"
 *
 * Strategy: combine SLA urgency with actionability today.
 * - Exclude DELIVERED orders.
 * - Prioritize orders ops can actually move right now (ISSUED quick-win delivery,
 *   DOCS_CHECKED ready to submit, RECEIVED ready to check) over externally waiting
 *   (SUBMITTED) or customer-blocked (ON_HOLD) orders.
 * - Exception: surface stale SUBMITTED (>=5 wd), stale ON_HOLD (>=5 wd), and legacy
 *   ON_HOLD rows missing a reason so silent bottlenecks don't vanish.
 * - Factor in customer neededBy conflicts/imminent deadlines and stage stagnation.
 */
export function evaluateOrderForTriage(
  order: TriageInputOrder,
  todayStr: string,
): Omit<TriageEvaluation, "rank"> {
  const status = computeOrderStatus(order, todayStr);
  let score = 0;
  const reasons: string[] = [];
  let category: TriageCategory = "ACTIONABLE";

  // 1. SLA urgency (Late and At Risk)
  if (status.isLate) {
    const overdueDays = Math.abs(status.daysUntilDue);
    const latePenalty = Math.min(overdueDays, 10) * 8;
    score += 50 + latePenalty;
    reasons.push(
      `Late by ${overdueDays} working day${overdueDays === 1 ? "" : "s"}`,
    );
  } else if (status.isAtRisk) {
    if (status.daysUntilDue === 0) {
      score += 38;
      reasons.push("Due today");
    } else if (status.daysUntilDue === 1) {
      score += 28;
      reasons.push("Due tomorrow (1 wd left)");
    } else {
      score += 20;
      reasons.push(`At risk (${status.daysUntilDue} wd left)`);
    }
  }

  // 2. Actionability today vs. waiting states
  switch (order.stage) {
    case "ISSUED":
      score += 25;
      category = "ACTIONABLE";
      reasons.push("Quick win: issued and ready to deliver");
      break;
    case "DOCS_CHECKED":
      score += 15;
      category = "ACTIONABLE";
      reasons.push("Actionable: ready to submit");
      break;
    case "RECEIVED":
      score += 12;
      category = "ACTIONABLE";
      reasons.push("Actionable: ready for document check");
      break;
    case "SUBMITTED":
      if (status.daysInCurrentStage >= STALE_STAGE_WORKING_DAYS) {
        score += 10;
        category = "FOLLOW_UP";
        reasons.push(
          `Waiting on authority ${status.daysInCurrentStage} wd — chase status`,
        );
      } else {
        score -= 5;
        category = "WAIT";
        reasons.push("Waiting on external authority");
      }
      break;
    case "ON_HOLD": {
      const missingReason = !order.holdReason?.trim();
      const staleHold = status.daysInCurrentStage >= STALE_STAGE_WORKING_DAYS;
      if (missingReason || staleHold) {
        score += (missingReason ? 22 : 0) + (staleHold ? 15 : 0) - 10;
        category = "FOLLOW_UP";
        if (missingReason) {
          reasons.push("Missing hold reason — clarify with team");
        }
        if (staleHold) {
          reasons.push(
            `On hold ${status.daysInCurrentStage} wd — follow up with customer`,
          );
        }
      } else {
        score -= 15;
        category = "WAIT";
        reasons.push("On hold awaiting customer");
      }
      break;
    }
    case "DELIVERED":
      score = -Infinity;
      category = "WAIT";
      break;
  }

  // 3. Customer neededBy pressure
  if (order.neededBy) {
    if (status.neededByConflict) {
      score += 18;
      reasons.push(`Customer needs by ${order.neededBy} (before SLA due date)`);
    } else {
      const wdToNeeded = workingDaysBetween(todayStr, order.neededBy);
      if (wdToNeeded >= 0 && wdToNeeded <= 2) {
        score += 14;
        reasons.push(`Customer needs by ${order.neededBy}`);
      }
    }
  }

  // 4. Mild stagnation bump for orders sitting quietly > 2 working days
  if (status.daysInCurrentStage > 2 && order.stage !== "DELIVERED") {
    const bump = Math.min((status.daysInCurrentStage - 2) * 2, 12);
    score += bump;
    if (category === "ACTIONABLE") {
      reasons.push(`Sitting ${status.daysInCurrentStage} wd in stage`);
    }
  }

  return { priorityScore: score, category, reasons };
}

/**
 * Rank all non-delivered orders for the 9 AM queue and return up to `limit` items.
 * Ties break deterministically: score desc -> daysUntilDue asc -> reference asc.
 */
export function rankOrdersForDailyTriage<T extends TriageInputOrder>(
  orders: T[],
  todayStr: string,
  limit = 10,
): Array<T & { triage: TriageEvaluation }> {
  const scored = orders
    .filter((o) => o.stage !== "DELIVERED")
    .map((order) => {
      const status = computeOrderStatus(order, todayStr);
      const evaluation = evaluateOrderForTriage(order, todayStr);
      return { order, status, evaluation };
    })
    .sort((a, b) => {
      if (b.evaluation.priorityScore !== a.evaluation.priorityScore) {
        return b.evaluation.priorityScore - a.evaluation.priorityScore;
      }
      if (a.status.daysUntilDue !== b.status.daysUntilDue) {
        return a.status.daysUntilDue - b.status.daysUntilDue;
      }
      return a.order.reference.localeCompare(b.order.reference);
    });

  return scored.slice(0, Math.max(0, limit)).map((entry, idx) => ({
    ...entry.order,
    triage: {
      rank: idx + 1,
      ...entry.evaluation,
    },
  }));
}
