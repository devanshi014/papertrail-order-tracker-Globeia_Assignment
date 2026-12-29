import { PrismaClient } from "@prisma/client";
import fs from "node:fs";
import path from "node:path";

interface RawOrder {
  reference: string;
  customerName: string;
  email: string;
  service: string;
  receivedOn: string;
  stage: string;
  stageSince: string;
  neededBy: string | null;
  heldFrom: string | null;
  holdReason: string | null;
}

const prisma = new PrismaClient();

async function main() {
  const dataPath = path.join(process.cwd(), "data", "orders.json");
  const raw = fs.readFileSync(dataPath, "utf-8");
  const orders = JSON.parse(raw) as RawOrder[];

  for (const order of orders) {
    // Normalize email casing/whitespace (handles PT-1003: "Mei.Tanaka@Example.com ").
    // Keep potential duplicates (PT-1007 / PT-1008) intact — ops should verify, never drop silently.
    // Allow legacy ON_HOLD rows with null holdReason (PT-1009) to load cleanly.
    const normalizedEmail = order.email.trim().toLowerCase();
    const normalizedRef = order.reference.trim().toUpperCase();

    await prisma.order.upsert({
      where: { reference: normalizedRef },
      update: {
        customerName: order.customerName.trim(),
        email: normalizedEmail,
        service: order.service,
        receivedOn: order.receivedOn,
        stage: order.stage,
        stageSince: order.stageSince,
        neededBy: order.neededBy,
        heldFrom: order.heldFrom,
        holdReason: order.holdReason,
      },
      create: {
        reference: normalizedRef,
        customerName: order.customerName.trim(),
        email: normalizedEmail,
        service: order.service,
        receivedOn: order.receivedOn,
        stage: order.stage,
        stageSince: order.stageSince,
        neededBy: order.neededBy,
        heldFrom: order.heldFrom,
        holdReason: order.holdReason,
      },
    });
  }

  const total = await prisma.order.count();
  console.log(`Seeded ${orders.length} orders (total rows in DB: ${total}).`);
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
