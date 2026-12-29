import { NextRequest } from "next/server";
import { afterAll, describe, expect, it } from "vitest";
import { GET as getOrders } from "../src/app/api/orders/route";
import { GET as getOrderHistory } from "../src/app/api/orders/[id]/history/route";
import { POST as transitionOrder } from "../src/app/api/orders/[id]/transition/route";
import { POST as lookupStatus } from "../src/app/api/status/route";
import { prisma } from "../src/lib/prisma";

function jsonRequest(url: string, method: string, body?: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

afterAll(async () => {
  await prisma.$disconnect();
});

describe("API routes integration", () => {
  it("GET /api/orders returns baseline counts, filters, and duplicate flags", async () => {
    const res = await getOrders(new NextRequest("http://localhost/api/orders"));
    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.today).toBe("2027-01-11");
    expect(data.summary).toEqual({
      total: 12,
      open: 11,
      late: 4,
      atRisk: 4,
      onHold: 2,
    });
    expect(
      data.orders.find((o: { reference: string }) => o.reference === "PT-1007")
        ?.possibleDuplicate,
    ).toBe(true);
    expect(
      data.orders.find((o: { reference: string }) => o.reference === "PT-1008")
        ?.possibleDuplicate,
    ).toBe(true);

    const lateRes = await getOrders(
      new NextRequest("http://localhost/api/orders?status=late"),
    );
    const lateData = await lateRes.json();
    expect(lateData.orders.map((o: { reference: string }) => o.reference).sort()).toEqual([
      "PT-1001",
      "PT-1009",
      "PT-1010",
      "PT-1012",
    ]);

    const top10Res = await getOrders(
      new NextRequest("http://localhost/api/orders?view=top10"),
    );
    const top10Data = await top10Res.json();
    expect(top10Data.orders).toHaveLength(10);
    expect(
      top10Data.orders.some((o: { reference: string }) => o.reference === "PT-1005"),
    ).toBe(false);

    const badFilter = await getOrders(
      new NextRequest("http://localhost/api/orders?status=unknown"),
    );
    expect(badFilter.status).toBe(400);
  });

  it("POST /api/orders/[id]/transition rejects illegal moves directly", async () => {
    const delivered = await prisma.order.findUniqueOrThrow({
      where: { reference: "PT-1005" },
    });
    const held = await prisma.order.findUniqueOrThrow({
      where: { reference: "PT-1004" },
    });
    const received = await prisma.order.findUniqueOrThrow({
      where: { reference: "PT-1003" },
    });

    const holdDelivered = await transitionOrder(
      jsonRequest(
        `http://localhost/api/orders/${delivered.id}/transition`,
        "POST",
        { action: "HOLD", actorName: "Devanshi", reason: "Should fail" },
      ),
      { params: Promise.resolve({ id: String(delivered.id) }) },
    );
    expect(holdDelivered.status).toBe(409);

    const holdNoReason = await transitionOrder(
      jsonRequest(
        `http://localhost/api/orders/${received.id}/transition`,
        "POST",
        { action: "HOLD", actorName: "Devanshi", reason: "   " },
      ),
      { params: Promise.resolve({ id: String(received.id) }) },
    );
    expect(holdNoReason.status).toBe(400);

    const advanceOnHold = await transitionOrder(
      jsonRequest(
        `http://localhost/api/orders/${held.id}/transition`,
        "POST",
        { action: "ADVANCE", actorName: "Devanshi" },
      ),
      { params: Promise.resolve({ id: String(held.id) }) },
    );
    expect(advanceOnHold.status).toBe(409);

    const badAction = await transitionOrder(
      jsonRequest(
        `http://localhost/api/orders/${received.id}/transition`,
        "POST",
        { action: "SKIP_TO_DELIVERED", actorName: "Devanshi" },
      ),
      { params: Promise.resolve({ id: String(received.id) }) },
    );
    expect(badAction.status).toBe(400);
  });

  it("persists HOLD + RESUME atomically and records history (restores row after)", async () => {
    const original = await prisma.order.findUniqueOrThrow({
      where: { reference: "PT-1003" },
    });
    const createdHistoryIds: number[] = [];

    try {
      const holdRes = await transitionOrder(
        jsonRequest(
          `http://localhost/api/orders/${original.id}/transition`,
          "POST",
          { action: "HOLD", actorName: "Devanshi", reason: "Need clearer scan" },
        ),
        { params: Promise.resolve({ id: String(original.id) }) },
      );
      expect(holdRes.status).toBe(200);
      const holdData = await holdRes.json();
      expect(holdData.order.stage).toBe("ON_HOLD");
      expect(holdData.order.heldFrom).toBe("RECEIVED");
      expect(holdData.order.holdReason).toBe("Need clearer scan");
      createdHistoryIds.push(holdData.historyEntry.id);

      const resumeRes = await transitionOrder(
        jsonRequest(
          `http://localhost/api/orders/${original.id}/transition`,
          "POST",
          { action: "RESUME", actorName: "Devanshi" },
        ),
        { params: Promise.resolve({ id: String(original.id) }) },
      );
      expect(resumeRes.status).toBe(200);
      const resumeData = await resumeRes.json();
      expect(resumeData.order.stage).toBe("RECEIVED");
      expect(resumeData.order.heldFrom).toBeNull();
      expect(resumeData.order.holdReason).toBeNull();
      createdHistoryIds.push(resumeData.historyEntry.id);

      const historyRes = await getOrderHistory(
        new NextRequest(`http://localhost/api/orders/${original.id}/history`),
        { params: Promise.resolve({ id: String(original.id) }) },
      );
      expect(historyRes.status).toBe(200);
      const historyData = await historyRes.json();
      expect(historyData.history.length).toBeGreaterThanOrEqual(2);
      expect(historyData.history[0].action).toBe("RESUME");
      expect(historyData.history[1].action).toBe("HOLD");
    } finally {
      if (createdHistoryIds.length > 0) {
        await prisma.orderHistory.deleteMany({
          where: { id: { in: createdHistoryIds } },
        });
      }
      await prisma.order.update({
        where: { id: original.id },
        data: {
          stage: original.stage,
          stageSince: original.stageSince,
          heldFrom: original.heldFrom,
          holdReason: original.holdReason,
        },
      });
    }
  });

  it("POST /api/status normalizes messy email/ref, redacts internals, and uses generic 404", async () => {
    const okRes = await lookupStatus(
      jsonRequest("http://localhost/api/status", "POST", {
        reference: "  pt-1003 ",
        email: " Mei.Tanaka@Example.com  ",
      }),
    );
    expect(okRes.status).toBe(200);
    const dto = await okRes.json();
    expect(dto.reference).toBe("PT-1003");
    expect(dto.customerFirstName).toBe("Mei");
    expect(dto.isLate).toBeUndefined();
    expect(dto.isAtRisk).toBeUndefined();
    expect(dto.possibleDuplicate).toBeUndefined();
    expect(dto.holdReason).toBeUndefined();

    const wrongEmail = await lookupStatus(
      jsonRequest("http://localhost/api/status", "POST", {
        reference: "PT-1003",
        email: "wrong@example.com",
      }),
    );
    const missingRef = await lookupStatus(
      jsonRequest("http://localhost/api/status", "POST", {
        reference: "PT-9999",
        email: "wrong@example.com",
      }),
    );

    expect(wrongEmail.status).toBe(404);
    expect(missingRef.status).toBe(404);
    expect((await wrongEmail.json()).error).toBe((await missingRef.json()).error);
  });
});
