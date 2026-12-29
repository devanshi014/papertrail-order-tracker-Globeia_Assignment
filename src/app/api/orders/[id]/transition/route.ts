import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { TODAY } from "@/lib/config";
import { assertValidOrderFields, enrichOrders } from "@/lib/orderService";
import { prisma } from "@/lib/prisma";
import { validateTransition } from "@/lib/stateMachine";

const transitionSchema = z.object({
  action: z.enum(["ADVANCE", "HOLD", "RESUME"]),
  actorName: z.string({ required_error: "Operator name is required." }),
  reason: z.string().nullable().optional(),
});

class HttpError extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: rawId } = await context.params;
    const orderId = Number(rawId);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return NextResponse.json(
        { error: "Order ID must be a positive integer." },
        { status: 400 },
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 },
      );
    }

    const parsed = transitionSchema.safeParse(body);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? "Invalid transition payload.";
      return NextResponse.json({ error: message }, { status: 400 });
    }

    const { action, actorName, reason } = parsed.data;

    const { updatedOrder, historyEntry } = await prisma.$transaction(async (tx) => {
      const existing = await tx.order.findUnique({ where: { id: orderId } });
      if (!existing) {
        throw new HttpError(404, "Order not found.");
      }

      const { stage } = assertValidOrderFields(existing);
      const decision = validateTransition(
        {
          stage,
          heldFrom: existing.heldFrom,
          holdReason: existing.holdReason,
        },
        { action, actorName, reason },
      );

      if (!decision.ok) {
        throw new HttpError(decision.statusCode, decision.error);
      }

      const updated = await tx.order.update({
        where: { id: existing.id },
        data: {
          stage: decision.nextState.stage,
          stageSince: TODAY,
          heldFrom: decision.nextState.heldFrom,
          holdReason: decision.nextState.holdReason,
        },
      });

      const history = await tx.orderHistory.create({
        data: {
          orderId: existing.id,
          action,
          fromStage: existing.stage,
          toStage: decision.nextState.stage,
          reason: decision.nextState.reason,
          actorName: decision.nextState.actorName,
        },
      });

      return { updatedOrder: updated, historyEntry: history };
    });

    // Recompute duplicate/status/triage context so client receives a fresh enriched record.
    const allOrders = await prisma.order.findMany({ orderBy: { reference: "asc" } });
    const { enriched, summary } = enrichOrders(allOrders, TODAY);
    const enrichedUpdated =
      enriched.find((o) => o.id === updatedOrder.id) ?? null;

    return NextResponse.json({
      order: enrichedUpdated,
      historyEntry,
      summary,
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    console.error("POST /api/orders/[id]/transition failed:", error);
    return NextResponse.json(
      { error: "Failed to transition order." },
      { status: 500 },
    );
  }
}
