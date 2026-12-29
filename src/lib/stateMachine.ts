import {
  STAGE_LABELS,
  STAGE_ORDER,
  isActiveStage,
  type ActiveStage,
  type OrderStage,
} from "./config";

export type TransitionAction = "ADVANCE" | "HOLD" | "RESUME";

export interface TransitionOrderState {
  stage: OrderStage;
  heldFrom: string | null;
  holdReason: string | null;
}

export interface TransitionPayload {
  action: TransitionAction;
  actorName: string;
  reason?: string | null;
}

export interface TransitionNextState {
  stage: OrderStage;
  heldFrom: ActiveStage | null;
  holdReason: string | null;
  reason: string | null;
  actorName: string;
}

export type TransitionResult =
  | { ok: true; nextState: TransitionNextState }
  | { ok: false; error: string; statusCode: 400 | 409 };

/** Return the next sequential stage, or null if none (DELIVERED or ON_HOLD). */
export function getNextStage(stage: OrderStage): ActiveStage | null {
  if (!isActiveStage(stage)) return null;
  const idx = STAGE_ORDER.indexOf(stage);
  if (idx === -1 || idx >= STAGE_ORDER.length - 1) return null;
  return STAGE_ORDER[idx + 1];
}

/**
 * Pure server-side rule enforcer for order lifecycle transitions.
 *
 * Rules:
 * - Every transition requires a non-empty trimmed actorName.
 * - ADVANCE moves strictly one step forward along STAGE_ORDER. Rejected for DELIVERED and ON_HOLD.
 * - HOLD is allowed from any stage except DELIVERED and ON_HOLD, and requires a non-empty reason.
 * - RESUME is only allowed from ON_HOLD when heldFrom is valid; restores heldFrom and clears hold fields.
 */
export function validateTransition(
  order: TransitionOrderState,
  payload: TransitionPayload,
): TransitionResult {
  const actorName = payload.actorName?.trim() ?? "";
  if (!actorName) {
    return {
      ok: false,
      error: "Operator name is required to record this change.",
      statusCode: 400,
    };
  }

  switch (payload.action) {
    case "ADVANCE": {
      if (order.stage === "DELIVERED") {
        return {
          ok: false,
          error: "Delivered orders cannot be advanced further.",
          statusCode: 409,
        };
      }
      if (order.stage === "ON_HOLD") {
        return {
          ok: false,
          error: "Cannot advance an order while it is on hold. Resume it first.",
          statusCode: 409,
        };
      }

      const nextStage = getNextStage(order.stage);
      if (!nextStage) {
        return {
          ok: false,
          error: `No valid next stage from "${order.stage}".`,
          statusCode: 409,
        };
      }

      return {
        ok: true,
        nextState: {
          stage: nextStage,
          heldFrom: null,
          holdReason: null,
          reason: payload.reason?.trim() || null,
          actorName,
        },
      };
    }

    case "HOLD": {
      if (order.stage === "DELIVERED") {
        return {
          ok: false,
          error: "Delivered orders cannot be placed on hold.",
          statusCode: 409,
        };
      }
      if (order.stage === "ON_HOLD") {
        return {
          ok: false,
          error: "Order is already on hold.",
          statusCode: 409,
        };
      }

      const reason = payload.reason?.trim() ?? "";
      if (!reason) {
        return {
          ok: false,
          error: "A reason is required when putting an order on hold.",
          statusCode: 400,
        };
      }

      return {
        ok: true,
        nextState: {
          stage: "ON_HOLD",
          heldFrom: order.stage,
          holdReason: reason,
          reason,
          actorName,
        },
      };
    }

    case "RESUME": {
      if (order.stage !== "ON_HOLD") {
        return {
          ok: false,
          error: `Only on-hold orders can be resumed (current stage: ${STAGE_LABELS[order.stage]}).`,
          statusCode: 409,
        };
      }
      if (!order.heldFrom || !isActiveStage(order.heldFrom)) {
        return {
          ok: false,
          error: "Cannot resume order because its previous stage is missing or invalid.",
          statusCode: 409,
        };
      }

      return {
        ok: true,
        nextState: {
          stage: order.heldFrom,
          heldFrom: null,
          holdReason: null,
          reason: payload.reason?.trim() || null,
          actorName,
        },
      };
    }

    default: {
      return {
        ok: false,
        error: `Unsupported transition action: "${String(payload.action)}".`,
        statusCode: 400,
      };
    }
  }
}
