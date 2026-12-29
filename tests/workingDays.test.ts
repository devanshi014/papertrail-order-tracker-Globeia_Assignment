import { describe, expect, it } from "vitest";
import rawOrders from "../data/orders.json";
import { type OrderStage, type ServiceType } from "../src/lib/config";
import {
  addWorkingDays,
  computeOrderStatus,
  workingDaysBetween,
} from "../src/lib/workingDays";

const TODAY = "2027-01-11"; // Monday

describe("workingDays math", () => {
  it("counts Day 1 as the next Mon–Fri after a weekday receipt", () => {
    // Thu 2027-01-07 + 3 wd -> Fri (1), Mon (2), Tue (3) = 2027-01-12
    expect(addWorkingDays("2027-01-07", 3)).toBe("2027-01-12");
  });

  it("skips weekends when starting on Friday", () => {
    // Fri 2027-01-08 + 3 wd -> Mon (1), Tue (2), Wed (3) = 2027-01-13
    expect(addWorkingDays("2027-01-08", 3)).toBe("2027-01-13");
  });

  it("handles Saturday receipt PT-1006 (Day 1 = Monday 2027-01-04)", () => {
    // Sat 2027-01-02 + 10 wd -> Mon 2027-01-04 (1) ... Fri 2027-01-15 (10)
    expect(addWorkingDays("2027-01-02", 10)).toBe("2027-01-15");
  });

  it("computes signed workingDaysBetween accurately across weekends", () => {
    expect(workingDaysBetween("2027-01-08", "2027-01-11")).toBe(1); // Fri -> Mon
    expect(workingDaysBetween("2027-01-11", "2027-01-08")).toBe(-1); // Mon -> Fri
    expect(workingDaysBetween("2027-01-11", "2027-01-11")).toBe(0);
    expect(workingDaysBetween("2027-01-11", "2027-01-13")).toBe(2); // Mon -> Wed
  });

  it("rejects malformed or impossible calendar dates", () => {
    expect(() => addWorkingDays("2027-02-30", 1)).toThrow(/Invalid calendar date/);
    expect(() => addWorkingDays("11-01-2027", 1)).toThrow(/Invalid date format/);
  });
});

describe("computeOrderStatus rules", () => {
  it("flags an order due today (0 wd left) as At Risk, not Late", () => {
    const status = computeOrderStatus(
      {
        service: "APOSTILLE",
        receivedOn: "2026-12-31", // Thu + 7 wd = Mon 2027-01-11
        stage: "DOCS_CHECKED",
        stageSince: "2027-01-04",
        neededBy: "2027-01-13",
      },
      TODAY,
    );
    expect(status.dueDate).toBe("2027-01-11");
    expect(status.daysUntilDue).toBe(0);
    expect(status.isLate).toBe(false);
    expect(status.isAtRisk).toBe(true);
  });

  it("flags the exact 2-working-day boundary (PT-1007) as At Risk and detects neededByConflict", () => {
    const status = computeOrderStatus(
      {
        service: "FINGERPRINT",
        receivedOn: "2027-01-08", // Fri + 3 wd = Wed 2027-01-13
        stage: "RECEIVED",
        stageSince: "2027-01-08",
        neededBy: "2027-01-12",
      },
      TODAY,
    );
    expect(status.dueDate).toBe("2027-01-13");
    expect(status.daysUntilDue).toBe(2);
    expect(status.isLate).toBe(false);
    expect(status.isAtRisk).toBe(true);
    expect(status.neededByConflict).toBe(true);
  });

  it("does NOT flag an order 3 working days out as At Risk", () => {
    const status = computeOrderStatus(
      {
        service: "FINGERPRINT",
        receivedOn: "2027-01-11", // Mon + 3 wd = Thu 2027-01-14
        stage: "RECEIVED",
        stageSince: "2027-01-11",
        neededBy: null,
      },
      TODAY,
    );
    expect(status.daysUntilDue).toBe(3);
    expect(status.isLate).toBe(false);
    expect(status.isAtRisk).toBe(false);
  });

  it("never flags DELIVERED orders as Late or At Risk even when past due (PT-1005)", () => {
    const status = computeOrderStatus(
      {
        service: "APOSTILLE",
        receivedOn: "2026-12-21", // due 2026-12-30
        stage: "DELIVERED",
        stageSince: "2027-01-05",
        neededBy: null,
      },
      TODAY,
    );
    expect(status.dueDate).toBe("2026-12-30");
    expect(status.isLate).toBe(false);
    expect(status.isAtRisk).toBe(false);
    expect(status.neededByConflict).toBe(false);
  });

  it("matches the expected baseline summary across all 12 sample orders", () => {
    const statuses = rawOrders.map((o) => ({
      ref: o.reference,
      stage: o.stage,
      status: computeOrderStatus(
        {
          service: o.service as ServiceType,
          receivedOn: o.receivedOn,
          stage: o.stage as OrderStage,
          stageSince: o.stageSince,
          neededBy: o.neededBy,
        },
        TODAY,
      ),
    }));

    expect(statuses.filter((s) => s.status.isLate).map((s) => s.ref)).toEqual([
      "PT-1001",
      "PT-1009",
      "PT-1010",
      "PT-1012",
    ]);
    expect(statuses.filter((s) => s.status.isAtRisk).map((s) => s.ref)).toEqual([
      "PT-1002",
      "PT-1003",
      "PT-1007",
      "PT-1008",
    ]);
    expect(statuses.find((s) => s.ref === "PT-1006")?.status.dueDate).toBe(
      "2027-01-15",
    );
    expect(
      statuses.find((s) => s.ref === "PT-1011")?.status.neededByConflict,
    ).toBe(true);
  });
});
