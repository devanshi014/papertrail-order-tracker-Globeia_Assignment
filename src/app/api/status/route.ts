import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { toCustomerOrderDTO } from "@/lib/customerView";
import { assertValidOrderFields } from "@/lib/orderService";
import { prisma } from "@/lib/prisma";

const lookupSchema = z.object({
  reference: z.string().trim().min(1, "Order reference is required."),
  email: z.string().trim().email("Please enter a valid email address."),
});

const GENERIC_NOT_FOUND =
  "No order found matching that reference and email.";

export async function POST(request: NextRequest) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 },
      );
    }

    const parsed = lookupSchema.safeParse(body);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? "Invalid lookup input.";
      return NextResponse.json({ error: message }, { status: 400 });
    }

    const reference = parsed.data.reference.trim().toUpperCase();
    const email = parsed.data.email.trim().toLowerCase();

    // Generic 404 prevents leaking whether a given reference exists.
    const order = await prisma.order.findFirst({
      where: { reference, email },
    });

    if (!order) {
      return NextResponse.json({ error: GENERIC_NOT_FOUND }, { status: 404 });
    }

    const { service, stage } = assertValidOrderFields(order);
    const dto = toCustomerOrderDTO({
      reference: order.reference,
      customerName: order.customerName,
      service,
      receivedOn: order.receivedOn,
      stage,
      heldFrom: order.heldFrom,
    });

    return NextResponse.json(dto);
  } catch (error) {
    console.error("POST /api/status failed:", error);
    return NextResponse.json(
      { error: "Unable to look up order status right now." },
      { status: 500 },
    );
  }
}
