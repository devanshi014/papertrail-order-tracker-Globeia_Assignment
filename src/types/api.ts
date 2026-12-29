import type { ActiveStage, OrderStage, ServiceType } from "@/lib/config";
import type { CustomerOrderDTO } from "@/lib/customerView";
import type { TriageEvaluation } from "@/lib/triage";
import type { ComputedOrderStatus } from "@/lib/workingDays";

export interface ApiOrder {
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

export interface OrderSummary {
  total: number;
  open: number;
  late: number;
  atRisk: number;
  onHold: number;
}

export interface OrdersApiResponse {
  today: string;
  summary: OrderSummary;
  orders: ApiOrder[];
}

export interface HistoryEntry {
  id: number;
  orderId: number;
  action: "ADVANCE" | "HOLD" | "RESUME";
  fromStage: OrderStage;
  toStage: OrderStage;
  reason: string | null;
  actorName: string;
  createdAt: string;
}

export type { CustomerOrderDTO };
