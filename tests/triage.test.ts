import { describe, expect, it } from "vitest";
import rawOrders from "../data/orders.json";
import { type OrderStage, type ServiceType } from "../src/lib/config";
import {
  rankOrdersForDailyTriage,
  type TriageInputOrder,
} from "../src/lib/triage";

const TODAY = "2027-01-11";

const sampleOrders: TriageInputOrder[] = rawOrders.map((o, idx) => ({
  id: idx + 1,
  reference: o.reference,
  service: o.service as ServiceType,
  receivedOn: o.receivedOn,
  stage: o.stage as OrderStage,
  stageSince: o.stageSince,
  neededBy: o.neededBy,
  heldFrom: o.heldFrom,
  holdReason: o.holdReason,
}));

describe("rankOrdersForDailyTriage", () => {
  it("excludes DELIVERED orders (PT-1005) and respects the limit", () => {
    const top10 = rankOrdersForDailyTriage(sampleOrders, TODAY, 10);
    expect(top10).toHaveLength(10);
    expect(top10.some((o) => o.reference === "PT-1005")).toBe(false);
    expect(top10[0].triage.rank).toBe(1);
    expect(top10[9].triage.rank).toBe(10);
  });

  it("ranks late actionable orders (PT-1010, PT-1012) ahead of non-urgent SUBMITTED (PT-1006)", () => {
    const allRanked = rankOrdersForDailyTriage(sampleOrders, TODAY, 20);
    const rankOf = (ref: string) =>
      allRanked.findIndex((o) => o.reference === ref);

    expect(rankOf("PT-1010")).toBeLessThan(rankOf("PT-1006"));
    expect(rankOf("PT-1012")).toBeLessThan(rankOf("PT-1006"));
    expect(rankOf("PT-1010")).toBeLessThan(rankOf("PT-1004"));
  });

  it("surfaces stale legacy hold PT-1009 as FOLLOW_UP ahead of normal hold PT-1004", () => {
    const allRanked = rankOrdersForDailyTriage(sampleOrders, TODAY, 20);
    const pt1009 = allRanked.find((o) => o.reference === "PT-1009");
    const pt1004 = allRanked.find((o) => o.reference === "PT-1004");

    expect(pt1009?.triage.category).toBe("FOLLOW_UP");
    expect(pt1009?.triage.reasons.join(" ")).toMatch(/Missing hold reason/i);
    expect(pt1004?.triage.category).toBe("WAIT");
    expect(pt1009!.triage.rank).toBeLessThan(pt1004!.triage.rank);
  });

  it("breaks ties deterministically by reference ascending", () => {
    const top10 = rankOrdersForDailyTriage(sampleOrders, TODAY, 10);
    const pt1007 = top10.find((o) => o.reference === "PT-1007");
    const pt1008 = top10.find((o) => o.reference === "PT-1008");
    expect(pt1007 && pt1008).toBeTruthy();
    expect(pt1007!.triage.rank).toBeLessThan(pt1008!.triage.rank);
  });
});
