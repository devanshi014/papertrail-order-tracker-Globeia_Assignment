import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(
  _request: NextRequest,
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

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true, reference: true },
    });

    if (!order) {
      return NextResponse.json({ error: "Order not found." }, { status: 404 });
    }

    const history = await prisma.orderHistory.findMany({
      where: { orderId: order.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });

    return NextResponse.json({
      orderId: order.id,
      reference: order.reference,
      history,
    });
  } catch (error) {
    console.error("GET /api/orders/[id]/history failed:", error);
    return NextResponse.json(
      { error: "Failed to load order history." },
      { status: 500 },
    );
  }
}
