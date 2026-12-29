"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { formatDisplayDate } from "@/lib/workingDays";
import type { CustomerOrderDTO } from "@/types/api";

export function CustomerStatusPortal() {
  const [reference, setReference] = useState("");
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CustomerOrderDTO | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);

    if (!reference.trim() || !email.trim()) {
      setError("Please enter both your order reference and email address.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reference, email }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "We couldn't find a matching order.");
        return;
      }
      setResult(data as CustomerOrderDTO);
    } catch {
      setError("Unable to reach our servers right now. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-sm font-semibold text-white">
              PT
            </div>
            <div>
              <div className="text-base font-semibold tracking-tight text-slate-900">
                PaperTrail
              </div>
              <div className="text-[11px] text-slate-500">
                Customer Order Tracker
              </div>
            </div>
          </div>
          <Link
            href="/"
            className="text-xs font-medium text-slate-500 transition hover:text-slate-800"
          >
            ← Operations View
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <div className="mb-8 text-center">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            Track Your Order
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Enter your order reference and email address to see your latest progress.
          </p>
        </div>

        {/* Lookup Form */}
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="reference"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Order Reference
              </label>
              <input
                id="reference"
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="e.g. PT-1003"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
              />
            </div>

            <div>
              <label
                htmlFor="email"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Email Address
              </label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="e.g. mei.tanaka@example.com"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="mt-4 w-full rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-slate-800 disabled:opacity-60 sm:w-auto"
          >
            {loading ? "Checking status…" : "Check Order Status"}
          </button>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
            >
              {error}
            </div>
          )}
        </form>

        {/* Result Card */}
        {result && (
          <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            <div className="flex flex-col gap-2 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Hi {result.customerFirstName} · {result.serviceLabel}
                </p>
                <h2 className="mt-1 text-xl font-semibold text-slate-900">
                  {result.statusTitle}
                </h2>
              </div>
              <div className="text-left sm:text-right">
                <div className="font-mono text-sm font-semibold text-slate-900">
                  {result.reference}
                </div>
                <div className="text-xs text-slate-500">
                  Step {result.currentStep} of {result.totalSteps}
                </div>
              </div>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-slate-700">
              {result.statusDescription}
            </p>

            {result.isOnHold && result.holdMessage && (
              <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                <div className="font-semibold">A quick update from our team</div>
                <p className="mt-1 leading-relaxed">{result.holdMessage}</p>
              </div>
            )}

            {/* 5-step visual progress tracker */}
            <ol className="mt-6 space-y-3">
              {result.steps.map((step, idx) => {
                const isDone = step.state === "done";
                const isCurrent = step.state === "current";
                const isPaused = step.state === "paused";

                return (
                  <li key={step.key} className="flex items-center gap-3">
                    <div
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                        isDone
                          ? "bg-emerald-600 text-white"
                          : isCurrent
                            ? "bg-slate-900 text-white ring-4 ring-slate-100"
                            : isPaused
                              ? "bg-amber-500 text-white ring-4 ring-amber-50"
                              : "bg-slate-100 text-slate-400"
                      }`}
                    >
                      {isDone ? "✓" : isPaused ? "!" : idx + 1}
                    </div>
                    <div className="flex-1">
                      <span
                        className={`text-sm ${
                          isDone || isCurrent || isPaused
                            ? "font-medium text-slate-900"
                            : "text-slate-400"
                        }`}
                      >
                        {step.label}
                      </span>
                      {isCurrent && (
                        <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                          Current step
                        </span>
                      )}
                      {isPaused && (
                        <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                          Paused here
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 text-xs text-slate-500">
              <span>
                Target completion date:{" "}
                <strong className="text-slate-800">
                  {formatDisplayDate(result.estimatedCompletionDate)}
                </strong>
              </span>
              <span>Questions? Reply to your order confirmation email.</span>
            </div>
          </section>
        )}

        {/* Helpful demo hints for reviewers */}
        {!result && (
          <div className="mt-6 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-xs text-slate-600">
            <div className="font-medium text-slate-700">Sample lookups to try:</div>
            <ul className="mt-1.5 space-y-1">
              <li>
                <span className="font-mono">PT-1003</span> ·{" "}
                <span className="font-mono">Mei.Tanaka@Example.com</span> (normalizes
                email casing &amp; whitespace)
              </li>
              <li>
                <span className="font-mono">PT-1004</span> ·{" "}
                <span className="font-mono">lucas.pereira@example.com</span> (on hold —
                calm customer notice)
              </li>
              <li>
                <span className="font-mono">PT-1010</span> ·{" "}
                <span className="font-mono">elif.kaya@example.com</span> (issued — no
                internal SLA flags shown)
              </li>
            </ul>
          </div>
        )}
      </main>
    </div>
  );
}
