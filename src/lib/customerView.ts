import {
  SERVICE_LABELS,
  STAGE_ORDER,
  isActiveStage,
  type ActiveStage,
  type OrderStage,
  type ServiceType,
} from "./config";
import { addWorkingDays } from "./workingDays";
import { SERVICE_TARGET_DAYS } from "./config";

export interface CustomerOrderInput {
  reference: string;
  customerName: string;
  service: ServiceType;
  receivedOn: string;
  stage: OrderStage;
  heldFrom: string | null;
}

export type CustomerStepState = "done" | "current" | "upcoming" | "paused";

export interface CustomerStep {
  key: ActiveStage;
  label: string;
  state: CustomerStepState;
}

/**
 * Explicitly redacted DTO returned to the Customer Status Page (mini SmartPortal).
 * Never exposes: isLate, isAtRisk, daysUntilDue, actorName, possibleDuplicate,
 * neededByConflict, triage score/reasons, raw OrderHistory, or internal holdReason notes.
 */
export interface CustomerOrderDTO {
  reference: string;
  customerFirstName: string;
  serviceLabel: string;
  currentStep: number;
  totalSteps: number;
  statusTitle: string;
  statusDescription: string;
  isOnHold: boolean;
  holdMessage: string | null;
  estimatedCompletionDate: string;
  steps: CustomerStep[];
}

const CUSTOMER_STEP_LABELS: Record<ActiveStage, string> = {
  RECEIVED: "Order received",
  DOCS_CHECKED: "Documents reviewed",
  SUBMITTED: "Submitted for processing",
  ISSUED: "Document issued",
  DELIVERED: "Delivered",
};

const CUSTOMER_COPY: Record<ActiveStage, { title: string; description: string }> = {
  RECEIVED: {
    title: "We've received your order",
    description:
      "Your request is in our queue and our team will begin reviewing your documents shortly.",
  },
  DOCS_CHECKED: {
    title: "Your documents have been reviewed",
    description:
      "Everything looks ready on our side and your application is being prepared for submission.",
  },
  SUBMITTED: {
    title: "Submitted to the issuing authority",
    description:
      "Your application is currently being processed by the relevant authority. We'll update you as soon as it progresses.",
  },
  ISSUED: {
    title: "Your document has been issued",
    description:
      "Good news — your official document is ready and we are preparing it for delivery.",
  },
  DELIVERED: {
    title: "Delivered",
    description:
      "Your order has been completed and delivered. Thank you for choosing PaperTrail.",
  },
};

export function toCustomerOrderDTO(order: CustomerOrderInput): CustomerOrderDTO {
  const firstName = order.customerName.trim().split(/\s+/)[0] || "there";
  const serviceLabel = SERVICE_LABELS[order.service];
  const estimatedCompletionDate = addWorkingDays(
    order.receivedOn,
    SERVICE_TARGET_DAYS[order.service],
  );

  const isOnHold = order.stage === "ON_HOLD";
  const anchorStage: ActiveStage =
    order.stage === "ON_HOLD"
      ? order.heldFrom && isActiveStage(order.heldFrom)
        ? order.heldFrom
        : "RECEIVED"
      : order.stage;

  const anchorIdx = STAGE_ORDER.indexOf(anchorStage);

  const steps: CustomerStep[] = STAGE_ORDER.map((stage, idx) => {
    let state: CustomerStepState;
    if (idx < anchorIdx) {
      state = "done";
    } else if (idx === anchorIdx) {
      state = isOnHold ? "paused" : "current";
    } else {
      state = "upcoming";
    }
    return {
      key: stage,
      label: CUSTOMER_STEP_LABELS[stage],
      state,
    };
  });

  if (isOnHold) {
    return {
      reference: order.reference,
      customerFirstName: firstName,
      serviceLabel,
      currentStep: anchorIdx + 1,
      totalSteps: STAGE_ORDER.length,
      statusTitle: "Action needed to continue",
      statusDescription:
        "We've briefly paused your application while we wait for a quick clarification or updated document.",
      isOnHold: true,
      holdMessage:
        "Please check your email for a message from our support team, or reply with your order reference and we'll help you get moving again right away.",
      estimatedCompletionDate,
      steps,
    };
  }

  const copy = CUSTOMER_COPY[anchorStage];
  return {
    reference: order.reference,
    customerFirstName: firstName,
    serviceLabel,
    currentStep: anchorIdx + 1,
    totalSteps: STAGE_ORDER.length,
    statusTitle: copy.title,
    statusDescription: copy.description,
    isOnHold: false,
    holdMessage: null,
    estimatedCompletionDate,
    steps,
  };
}
