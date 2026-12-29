import { OpsDashboard } from "@/components/OpsDashboard";
import { TODAY } from "@/lib/config";
import { enrichOrders } from "@/lib/orderService";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const dbOrders = await prisma.order.findMany({
    orderBy: { reference: "asc" },
  });

  const { enriched, summary } = enrichOrders(dbOrders, TODAY);

  const sorted = [...enriched].sort((a, b) => {
    const aDone = a.stage === "DELIVERED" ? 1 : 0;
    const bDone = b.stage === "DELIVERED" ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    if (a.status.dueDate !== b.status.dueDate) {
      return a.status.dueDate.localeCompare(b.status.dueDate);
    }
    return a.reference.localeCompare(b.reference);
  });

  return (
    <OpsDashboard
      initialData={{
        today: TODAY,
        summary,
        orders: sorted,
      }}
    />
  );
}
