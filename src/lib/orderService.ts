import type { Order } from "@prisma/client";
import {
  isOrderStage,
  isServiceType,
  type ActiveStage,
  type OrderStage,
  type ServiceType,
} from "./config";
import { getNextStage } from "./stateMachine";
import {
  rankOrdersForDailyTriage,
  type TriageEvaluation,
} from "./triage";
import { computeOrderStatus, type ComputedOrderStatus } from "./workingDays";

export interface EnrichedOrder {
  id: number;
  reference: string;
  customerName: string;
  email: string;
  service: ServiceType;
  receivedOn: string;
  stage: OrderStage;
  stageSince: string;
  neededBy: string | null;
  heldFrom: string | null;
  holdReason: string | null;
  nextStage: ActiveStage | null;
  possibleDuplicate: boolean;
  status: ComputedOrderStatus;
  triage: TriageEvaluation | null;
}

export interface OrderSummaryCounts {
  total: number;
  open: number;
  late: number;
  atRisk: number;
  onHold: number;
}

function duplicateKey(order: Pick<Order, "email" | "service" | "receivedOn">): string {
  return `${order.email.trim().toLowerCase()}|${order.service}|${order.receivedOn}`;
}

export function buildDuplicateKeys(orders: Order[]): Set<string> {
  const counts = new Map<string, number>();
  for (const order of orders) {
    const key = duplicateKey(order);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const dupes = new Set<string>();
  for (const [key, count] of counts.entries()) {
    if (count > 1) dupes.add(key);
  }
  return dupes;
}

export function assertValidOrderFields(order: Order): {
  service: ServiceType;
  stage: OrderStage;
} {
  if (!isServiceType(order.service)) {
    throw new Error(`Invalid service "${order.service}" on order ${order.reference}`);
  }
  if (!isOrderStage(order.stage)) {
    throw new Error(`Invalid stage "${order.stage}" on order ${order.reference}`);
  }
  return { service: order.service, stage: order.stage };
}

export function enrichOrders(
  orders: Order[],
  todayStr: string,
): { enriched: EnrichedOrder[]; summary: OrderSummaryCounts } {
  const dupKeys = buildDuplicateKeys(orders);

  const normalized = orders.map((order) => {
    const { service, stage } = assertValidOrderFields(order);
    return { order, service, stage };
  });

  const ranked = rankOrdersForDailyTriage(
    normalized.map(({ order, service, stage }) => ({
      id: order.id,
      reference: order.reference,
      service,
      receivedOn: order.receivedOn,
      stage,
      stageSince: order.stageSince,
      neededBy: order.neededBy,
      heldFrom: order.heldFrom,
      holdReason: order.holdReason,
    })),
    todayStr,
    normalized.length,
  );
  const triageById = new Map(ranked.map((r) => [r.id, r.triage]));

  const summary: OrderSummaryCounts = {
    total: normalized.length,
    open: 0,
    late: 0,
    atRisk: 0,
    onHold: 0,
  };

  const enriched: EnrichedOrder[] = normalized.map(({ order, service, stage }) => {
    const status = computeOrderStatus(
      {
        service,
        receivedOn: order.receivedOn,
        stage,
        stageSince: order.stageSince,
        neededBy: order.neededBy,
      },
      todayStr,
    );

    if (stage !== "DELIVERED") summary.open += 1;
    if (status.isLate) summary.late += 1;
    if (status.isAtRisk) summary.atRisk += 1;
    if (stage === "ON_HOLD") summary.onHold += 1;

    return {
      id: order.id,
      reference: order.reference,
      customerName: order.customerName,
      email: order.email,
      service,
      receivedOn: order.receivedOn,
      stage,
      stageSince: order.stageSince,
      neededBy: order.neededBy,
      heldFrom: order.heldFrom,
      holdReason: order.holdReason,
      nextStage: getNextStage(stage),
      possibleDuplicate: dupKeys.has(duplicateKey(order)),
      status,
      triage: triageById.get(order.id) ?? null,
    };
  });

  return { enriched, summary };
}
