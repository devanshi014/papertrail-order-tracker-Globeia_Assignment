import { describe, expect, it } from "vitest";
import { toCustomerOrderDTO } from "../src/lib/customerView";

describe("toCustomerOrderDTO", () => {
  it("maps active stages to calm 5-step progress and redacts internal fields", () => {
    const dto = toCustomerOrderDTO({
      reference: "PT-1010",
      customerName: "Elif Kaya",
      service: "APOSTILLE",
      receivedOn: "2026-12-30",
      stage: "ISSUED",
      heldFrom: null,
    });

    expect(dto.customerFirstName).toBe("Elif");
    expect(dto.currentStep).toBe(4);
    expect(dto.totalSteps).toBe(5);
    expect(dto.isOnHold).toBe(false);
    expect(dto.holdMessage).toBeNull();
    expect(dto.steps.map((s) => s.state)).toEqual([
      "done",
      "done",
      "done",
      "current",
      "upcoming",
    ]);

    const keys = Object.keys(dto);
    for (const forbidden of [
      "isLate",
      "isAtRisk",
      "daysUntilDue",
      "actorName",
      "possibleDuplicate",
      "neededByConflict",
      "priorityScore",
      "holdReason",
    ]) {
      expect(keys).not.toContain(forbidden);
    }
  });

  it("shows a calm paused state for ON_HOLD orders anchored to heldFrom", () => {
    const dto = toCustomerOrderDTO({
      reference: "PT-1004",
      customerName: "Lucas Pereira",
      service: "POLICE_CERT",
      receivedOn: "2027-01-04",
      stage: "ON_HOLD",
      heldFrom: "DOCS_CHECKED",
    });

    expect(dto.isOnHold).toBe(true);
    expect(dto.currentStep).toBe(2);
    expect(dto.statusTitle).toBe("Action needed to continue");
    expect(dto.holdMessage).toBeTruthy();
    expect(dto.steps.map((s) => s.state)).toEqual([
      "done",
      "paused",
      "upcoming",
      "upcoming",
      "upcoming",
    ]);
  });
});
