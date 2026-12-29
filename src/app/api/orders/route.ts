import { NextRequest, NextResponse } from "next/server";
import { TODAY, isOrderStage } from "@/lib/config";
import { enrichOrders } from "@/lib/orderService";
import { prisma } from "@/lib/prisma";

const VALID_STATUS_FILTERS = new Set(["late", "at_risk", "on_track"]);
const VALID_VIEWS = new Set(["all", "top10"]);

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const stageParam = searchParams.get("stage");
    const statusParam = searchParams.get("status");
    const viewParam = searchParams.get("view") ?? "all";

    if (stageParam && stageParam !== "ALL" && !isOrderStage(stageParam)) {
      return NextResponse.json(
        { error: `Invalid stage filter: "${stageParam}".` },
        { status: 400 },
      );
    }

    if (statusParam && statusParam !== "all" && !VALID_STATUS_FILTERS.has(statusParam)) {
      return NextResponse.json(
        { error: `Invalid status filter: "${statusParam}".` },
        { status: 400 },
      );
    }

    if (!VALID_VIEWS.has(viewParam)) {
      return NextResponse.json(
        { error: `Invalid view parameter: "${viewParam}".` },
        { status: 400 },
      );
    }

    const dbOrders = await prisma.order.findMany({
      orderBy: { reference: "asc" },
    });

    const { enriched, summary } = enrichOrders(dbOrders, TODAY);

    let result = enriched;

    if (viewParam === "top10") {
      result = result
        .filter((o) => o.stage !== "DELIVERED" && o.triage !== null)
        .sort((a, b) => a.triage!.rank - b.triage!.rank)
        .slice(0, 10);
    } else {
      if (stageParam && stageParam !== "ALL") {
        result = result.filter((o) => o.stage === stageParam);
      }

      if (statusParam === "late") {
        result = result.filter((o) => o.status.isLate);
      } else if (statusParam === "at_risk") {
        result = result.filter((o) => o.status.isAtRisk);
      } else if (statusParam === "on_track") {
        result = result.filter(
          (o) => o.stage !== "DELIVERED" && !o.status.isLate && !o.status.isAtRisk,
        );
      }

      // Sort non-delivered orders by due date ascending, delivered orders last.
      result = [...result].sort((a, b) => {
        const aDone = a.stage === "DELIVERED" ? 1 : 0;
        const bDone = b.stage === "DELIVERED" ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        if (a.status.dueDate !== b.status.dueDate) {
          return a.status.dueDate.localeCompare(b.status.dueDate);
        }
        return a.reference.localeCompare(b.reference);
      });
    }

    return NextResponse.json({
      today: TODAY,
      summary,
      orders: result,
    });
  } catch (error) {
    console.error("GET /api/orders failed:", error);
    return NextResponse.json(
      { error: "Failed to load orders." },
      { status: 500 },
    );
  }
}
