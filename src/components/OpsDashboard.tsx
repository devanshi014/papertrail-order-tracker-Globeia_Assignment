"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  ALL_STAGES,
  SERVICE_LABELS,
  STAGE_LABELS,
  isOrderStage,
  type OrderStage,
} from "@/lib/config";
import { formatDisplayDate } from "@/lib/workingDays";
import type { ApiOrder, HistoryEntry, OrderSummary, OrdersApiResponse } from "@/types/api";

const OPERATOR_STORAGE_KEY = "papertrail.operatorName";

type ViewMode = "all" | "top10";
type StatusFilter = "all" | "late" | "at_risk" | "on_track";

function relativeDueText(order: ApiOrder): string {
  if (order.stage === "DELIVERED") return "Completed";
  const d = order.status.daysUntilDue;
  if (d < 0) {
    const abs = Math.abs(d);
    return `${abs} wd overdue`;
  }
  if (d === 0) return "Due today";
  if (d === 1) return "Due tomorrow";
  return `${d} wd left`;
}

function stageBadgeClass(stage: OrderStage): string {
  switch (stage) {
    case "DELIVERED":
      return "bg-emerald-50 text-emerald-700 ring-emerald-200";
    case "ISSUED":
      return "bg-teal-50 text-teal-700 ring-teal-200";
    case "SUBMITTED":
      return "bg-sky-50 text-sky-700 ring-sky-200";
    case "DOCS_CHECKED":
      return "bg-indigo-50 text-indigo-700 ring-indigo-200";
    case "ON_HOLD":
      return "bg-amber-50 text-amber-800 ring-amber-300";
    default:
      return "bg-slate-100 text-slate-700 ring-slate-200";
  }
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function OpsDashboard({ initialData }: { initialData: OrdersApiResponse }) {
  const [today, setToday] = useState(initialData.today);
  const [summary, setSummary] = useState<OrderSummary>(initialData.summary);
  const [orders, setOrders] = useState<ApiOrder[]>(initialData.orders);

  const [viewMode, setViewMode] = useState<ViewMode>("all");
  const [stageFilter, setStageFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [loading, setLoading] = useState(false);

  const [operatorName, setOperatorName] = useState("");
  const [operatorError, setOperatorError] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<number | null>(null);

  const [holdingOrderId, setHoldingOrderId] = useState<number | null>(null);
  const [holdReason, setHoldReason] = useState("");

  const [openHistoryOrderId, setOpenHistoryOrderId] = useState<number | null>(null);
  const [historyByOrder, setHistoryByOrder] = useState<Record<number, HistoryEntry[]>>({});
  const [historyLoadingId, setHistoryLoadingId] = useState<number | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(OPERATOR_STORAGE_KEY);
      if (saved) setOperatorName(saved);
    } catch {
      // Ignore storage errors in restricted browser contexts.
    }
  }, []);

  const handleOperatorChange = (value: string) => {
    setOperatorName(value);
    if (value.trim()) setOperatorError(null);
    try {
      window.localStorage.setItem(OPERATOR_STORAGE_KEY, value);
    } catch {
      // Ignore storage errors.
    }
  };

  const fetchOrders = useCallback(
    async (opts?: { view?: ViewMode; stage?: string; status?: StatusFilter }) => {
      const nextView = opts?.view ?? viewMode;
      const nextStage = opts?.stage ?? stageFilter;
      const nextStatus = opts?.status ?? statusFilter;

      const params = new URLSearchParams();
      params.set("view", nextView);
      if (nextView === "all") {
        if (nextStage !== "ALL") params.set("stage", nextStage);
        if (nextStatus !== "all") params.set("status", nextStatus);
      }

      setLoading(true);
      try {
        const res = await fetch(`/api/orders?${params.toString()}`, {
          cache: "no-store",
        });
        const data = await res.json();
        if (!res.ok) {
          setErrorBanner(data.error ?? "Failed to load orders.");
          return;
        }
        setToday(data.today);
        setSummary(data.summary);
        setOrders(data.orders);
      } catch {
        setErrorBanner("Network error while loading orders.");
      } finally {
        setLoading(false);
      }
    },
    [viewMode, stageFilter, statusFilter],
  );

  const loadHistory = async (orderId: number, force = false) => {
    if (!force && openHistoryOrderId === orderId) {
      setOpenHistoryOrderId(null);
      return;
    }
    setOpenHistoryOrderId(orderId);
    setHistoryLoadingId(orderId);
    try {
      const res = await fetch(`/api/orders/${orderId}/history`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorBanner(data.error ?? "Failed to load order history.");
        return;
      }
      setHistoryByOrder((prev) => ({ ...prev, [orderId]: data.history }));
    } catch {
      setErrorBanner("Network error while loading order history.");
    } finally {
      setHistoryLoadingId(null);
    }
  };

  const runTransition = async (
    order: ApiOrder,
    action: "ADVANCE" | "HOLD" | "RESUME",
    reason?: string,
  ) => {
    setErrorBanner(null);
    setSuccessBanner(null);

    const trimmedActor = operatorName.trim();
    if (!trimmedActor) {
      setOperatorError("Enter your name before updating an order.");
      setErrorBanner("Please enter your name in the Operator Name box at the top right.");
      return false;
    }

    setBusyOrderId(order.id);
    try {
      const res = await fetch(`/api/orders/${order.id}/transition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          actorName: trimmedActor,
          reason,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorBanner(data.error ?? "Could not update order.");
        return false;
      }

      const newStageLabel = STAGE_LABELS[data.order.stage as OrderStage] ?? data.order.stage;
      setSuccessBanner(`${order.reference} updated to ${newStageLabel} by ${trimmedActor}.`);
      setHoldingOrderId(null);
      setHoldReason("");

      await fetchOrders();
      if (openHistoryOrderId === order.id) {
        await loadHistory(order.id, true);
      } else {
        setHistoryByOrder((prev) => {
          const next = { ...prev };
          delete next[order.id];
          return next;
        });
      }
      return true;
    } catch {
      setErrorBanner("Network error while updating order.");
      return false;
    } finally {
      setBusyOrderId(null);
    }
  };

  const switchView = (next: ViewMode) => {
    setViewMode(next);
    setErrorBanner(null);
    void fetchOrders({ view: next });
  };

  const applyStageFilter = (next: string) => {
    setStageFilter(next);
    void fetchOrders({ view: "all", stage: next, status: statusFilter });
  };

  const applyStatusFilter = (next: StatusFilter) => {
    setStatusFilter(next);
    void fetchOrders({ view: "all", stage: stageFilter, status: next });
  };

  const jumpFromCard = (opts: { stage?: string; status?: StatusFilter }) => {
    const nextStage = opts.stage ?? "ALL";
    const nextStatus = opts.status ?? "all";
    setViewMode("all");
    setStageFilter(nextStage);
    setStatusFilter(nextStatus);
    void fetchOrders({ view: "all", stage: nextStage, status: nextStatus });
  };

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Header */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-sm font-semibold text-white">
                PT
              </div>
              <h1 className="text-xl font-semibold tracking-tight text-slate-900">
                PaperTrail Operations
              </h1>
              <span
                title="Fixed reference date from the assignment spec — change in src/lib/config.ts"
                className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-slate-200"
              >
                Simulated Today: {formatDisplayDate(today)}
              </span>
            </div>
            <p className="text-xs text-slate-500 sm:pl-11">
              Working-day SLA tracking (Mon–Fri, excluding public holidays)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-col">
              <label
                htmlFor="operator-name"
                className="mb-1 text-[11px] font-medium uppercase tracking-wide text-slate-500"
              >
                Your Name (Operator)
              </label>
              <input
                id="operator-name"
                type="text"
                value={operatorName}
                onChange={(e) => handleOperatorChange(e.target.value)}
                placeholder="e.g. Devanshi"
                className={`w-52 rounded-md border bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs outline-none transition placeholder:text-slate-400 focus:ring-2 ${
                  operatorError
                    ? "border-red-400 focus:border-red-500 focus:ring-red-100"
                    : "border-slate-300 focus:border-slate-500 focus:ring-slate-200"
                }`}
              />
            </div>

            <Link
              href="/status"
              className="mt-4 inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-xs transition hover:bg-slate-50 hover:text-slate-900"
            >
              Customer Status Portal
              <span aria-hidden="true">↗</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {/* Summary Cards */}
        <section className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
          <button
            type="button"
            onClick={() => jumpFromCard({ stage: "ALL", status: "all" })}
            className="rounded-lg border border-slate-200 bg-white p-4 text-left shadow-xs transition hover:border-slate-300"
          >
            <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Open Orders
            </div>
            <div className="mt-1 text-2xl font-semibold text-slate-900">
              {summary.open}
              <span className="ml-1.5 text-xs font-normal text-slate-400">
                / {summary.total} total
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => jumpFromCard({ status: "late" })}
            className="rounded-lg border border-red-200 bg-white p-4 text-left shadow-xs transition hover:border-red-300"
          >
            <div className="text-xs font-medium uppercase tracking-wide text-red-600">
              Late
            </div>
            <div className="mt-1 text-2xl font-semibold text-red-700">
              {summary.late}
            </div>
          </button>

          <button
            type="button"
            onClick={() => jumpFromCard({ status: "at_risk" })}
            className="rounded-lg border border-amber-200 bg-white p-4 text-left shadow-xs transition hover:border-amber-300"
          >
            <div className="text-xs font-medium uppercase tracking-wide text-amber-700">
              At Risk (≤ 2 wd)
            </div>
            <div className="mt-1 text-2xl font-semibold text-amber-700">
              {summary.atRisk}
            </div>
          </button>

          <button
            type="button"
            onClick={() => jumpFromCard({ stage: "ON_HOLD" })}
            className="rounded-lg border border-slate-200 bg-white p-4 text-left shadow-xs transition hover:border-slate-300"
          >
            <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
              On Hold
            </div>
            <div className="mt-1 text-2xl font-semibold text-slate-900">
              {summary.onHold}
            </div>
          </button>
        </section>

        {/* View Toggle & Filters */}
        <section className="mb-4 flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
          <div className="inline-flex rounded-md bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => switchView("all")}
              className={`rounded px-3 py-1.5 text-sm font-medium transition ${
                viewMode === "all"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              All Orders ({summary.total})
            </button>
            <button
              type="button"
              onClick={() => switchView("top10")}
              className={`rounded px-3 py-1.5 text-sm font-medium transition ${
                viewMode === "top10"
                  ? "bg-slate-900 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Today&apos;s Top 10 (9 AM Queue)
            </button>
          </div>

          {viewMode === "all" ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap items-center gap-1 rounded-md bg-slate-100 p-1">
                {(
                  [
                    ["all", "All"],
                    ["late", "Late"],
                    ["at_risk", "At Risk"],
                    ["on_track", "On Track"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => applyStatusFilter(value)}
                    className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                      statusFilter === value
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <select
                aria-label="Filter by stage"
                value={stageFilter}
                onChange={(e) => applyStageFilter(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-slate-500"
              >
                <option value="ALL">All Stages</option>
                {ALL_STAGES.map((stage) => (
                  <option key={stage} value={stage}>
                    {STAGE_LABELS[stage]}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <p className="text-xs text-slate-600">
              Ranks open orders by <strong>SLA urgency × actionability today</strong>,
              plus stale holds &amp; missing-reason follow-ups.
            </p>
          )}
        </section>

        {/* Feedback Banners */}
        {errorBanner && (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800"
          >
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="ml-4 text-xs font-medium text-red-700 hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {successBanner && (
          <div className="mb-4 flex items-center justify-between rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
            <span>{successBanner}</span>
            <button
              type="button"
              onClick={() => setSuccessBanner(null)}
              className="ml-4 text-xs font-medium text-emerald-700 hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Orders List */}
        <section className="space-y-3">
          {loading && (
            <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
              Refreshing orders…
            </div>
          )}

          {!loading && orders.length === 0 && (
            <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              No orders match the current filters.
            </div>
          )}

          {!loading &&
            orders.map((order) => {
              const isBusy = busyOrderId === order.id;
              const isHolding = holdingOrderId === order.id;
              const isHistoryOpen = openHistoryOrderId === order.id;
              const history = historyByOrder[order.id] ?? [];
              const heldFromLabel =
                order.heldFrom && isOrderStage(order.heldFrom)
                  ? STAGE_LABELS[order.heldFrom]
                  : order.heldFrom;

              return (
                <article
                  key={order.id}
                  className={`rounded-lg border bg-white p-4 shadow-xs transition ${
                    order.status.isLate
                      ? "border-red-200"
                      : order.status.isAtRisk
                        ? "border-amber-200"
                        : "border-slate-200"
                  }`}
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    {/* Left: Identity & Flags */}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {viewMode === "top10" && order.triage && (
                          <span className="inline-flex items-center rounded-md bg-slate-900 px-2 py-0.5 text-xs font-semibold text-white">
                            #{order.triage.rank}
                          </span>
                        )}

                        <span className="font-mono text-sm font-semibold text-slate-900">
                          {order.reference}
                        </span>
                        <span className="text-sm font-medium text-slate-800">
                          {order.customerName}
                        </span>
                        <span className="text-xs text-slate-500">
                          ({SERVICE_LABELS[order.service]})
                        </span>

                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${stageBadgeClass(
                            order.stage,
                          )}`}
                        >
                          {STAGE_LABELS[order.stage]}
                        </span>

                        {order.status.isLate && (
                          <span className="inline-flex items-center rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">
                            Late
                          </span>
                        )}

                        {order.status.isAtRisk && (
                          <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                            At Risk
                          </span>
                        )}

                        {order.possibleDuplicate && (
                          <span className="inline-flex items-center rounded-full bg-purple-50 px-2 py-0.5 text-xs font-medium text-purple-700 ring-1 ring-purple-200">
                            Possible duplicate
                          </span>
                        )}

                        {order.status.neededByConflict && (
                          <span className="inline-flex items-center rounded-full bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700 ring-1 ring-rose-200">
                            NeededBy conflict
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span>{order.email}</span>
                        <span>
                          Received: <strong>{order.receivedOn}</strong>
                        </span>
                        <span>
                          Due:{" "}
                          <strong
                            className={
                              order.status.isLate
                                ? "text-red-700"
                                : order.status.isAtRisk
                                  ? "text-amber-700"
                                  : "text-slate-900"
                            }
                          >
                            {order.status.dueDate}
                          </strong>{" "}
                          ({relativeDueText(order)})
                        </span>
                        {order.neededBy && (
                          <span>
                            Customer needs by:{" "}
                            <strong
                              className={
                                order.status.neededByConflict
                                  ? "text-rose-700"
                                  : "text-slate-800"
                              }
                            >
                              {order.neededBy}
                            </strong>
                          </span>
                        )}
                        <span>
                          In stage:{" "}
                          <strong>{order.status.daysInCurrentStage} wd</strong>{" "}
                          (since {order.stageSince})
                        </span>
                      </div>

                      {order.stage === "ON_HOLD" && (
                        <div className="rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900 ring-1 ring-amber-200">
                          <strong>Paused from:</strong>{" "}
                          {heldFromLabel ?? "Unknown stage"} &nbsp;·&nbsp;{" "}
                          <strong>Reason:</strong>{" "}
                          {order.holdReason?.trim()
                            ? order.holdReason
                            : "No reason recorded (legacy)"}
                        </div>
                      )}

                      {viewMode === "top10" && order.triage && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
                              order.triage.category === "ACTIONABLE"
                                ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                                : order.triage.category === "FOLLOW_UP"
                                  ? "bg-orange-50 text-orange-700 ring-1 ring-orange-200"
                                  : "bg-slate-100 text-slate-600 ring-1 ring-slate-200"
                            }`}
                          >
                            {order.triage.category.replace("_", " ")} · score{" "}
                            {order.triage.priorityScore}
                          </span>
                          {order.triage.reasons.map((reason) => (
                            <span
                              key={reason}
                              className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] text-slate-700"
                            >
                              {reason}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Right: Actions */}
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {order.nextStage && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void runTransition(order, "ADVANCE")}
                          className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Move to {STAGE_LABELS[order.nextStage]}
                        </button>
                      )}

                      {order.stage !== "DELIVERED" && order.stage !== "ON_HOLD" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setHoldingOrderId(isHolding ? null : order.id);
                            setHoldReason("");
                          }}
                          className="rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
                        >
                          Put on Hold
                        </button>
                      )}

                      {order.stage === "ON_HOLD" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void runTransition(order, "RESUME")}
                          className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-50"
                        >
                          Resume to {heldFromLabel ?? "previous stage"}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void loadHistory(order.id)}
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                      >
                        {isHistoryOpen ? "Hide History" : "History"}
                      </button>
                    </div>
                  </div>

                  {/* Inline Hold Form */}
                  {isHolding && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void runTransition(order, "HOLD", holdReason);
                      }}
                      className="mt-3 flex flex-col gap-2 rounded-md border border-amber-200 bg-amber-50/70 p-3 sm:flex-row sm:items-center"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={holdReason}
                        onChange={(e) => setHoldReason(e.target.value)}
                        placeholder="Required reason (e.g. Passport scan blurry — asked customer to re-upload)"
                        className="flex-1 rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          disabled={isBusy}
                          className="rounded-md bg-amber-700 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-amber-800 disabled:opacity-50"
                        >
                          Confirm Hold
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHoldingOrderId(null);
                            setHoldReason("");
                          }}
                          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Audit History Drawer */}
                  {isHistoryOpen && (
                    <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-3">
                      <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Order History ({order.reference})
                      </div>
                      {historyLoadingId === order.id ? (
                        <p className="text-xs text-slate-500">Loading history…</p>
                      ) : history.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          No changes recorded in the app yet.
                        </p>
                      ) : (
                        <ul className="space-y-1.5 text-xs text-slate-700">
                          {history.map((entry) => (
                            <li
                              key={entry.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded bg-white px-2.5 py-1.5 ring-1 ring-slate-200"
                            >
                              <div>
                                <span className="font-semibold text-slate-900">
                                  {entry.action}
                                </span>{" "}
                                · {STAGE_LABELS[entry.fromStage]} →{" "}
                                <strong>{STAGE_LABELS[entry.toStage]}</strong>
                                {entry.reason && (
                                  <span className="text-slate-600">
                                    {" "}
                                    — &ldquo;{entry.reason}&rdquo;
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                by <strong>{entry.actorName}</strong> ·{" "}
                                {formatTimestamp(entry.createdAt)}
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
        </section>
      </main>
    </div>
  );
}
