# PaperTrail

An order-tracking app for cross-border official document services (Police Certificates, Apostilles, and Fingerprinting), built for the Globeia engineering internship take-home assignment.

It includes:
- An **Operations Dashboard** (`/`) with working-day SLA tracking, stage/status filters, server-enforced lifecycle actions, audit history, and a **Today's Top 10 (9 AM Queue)** triage mode.
- A **Customer Status Portal** (`/status`) where customers enter their order reference and email to see plain-English progress with internal operational data redacted.

---

## Quick Start (3 Commands)

Requires Node.js 20+ and npm. No Docker, PostgreSQL, or `.env` file needed — SQLite (`prisma/dev.db`) is configured directly.

```bash
npm install
npm run setup
npm run dev
```

Open `http://localhost:3000` (Operations Dashboard) and `http://localhost:3000/status` (Customer Status Portal).

- **Run automated tests:** `npm test`
- **Production build check:** `npm run build`
- **Change "today" in one place:** edit `TODAY` in `src/lib/config.ts` or pass `PAPERTRAIL_TODAY=YYYY-MM-DD` (defaults to Monday `2027-01-11`).
- **Reset sample data at any time:** `npm run setup` (runs `prisma generate && prisma db push --force-reset && tsx prisma/seed.ts`).

---

## Choices Where Rules or Data Were Unclear

1. **Dirty email formatting (`PT-1003`):** Raw data contains `"Mei.Tanaka@Example.com "` with mixed case and a trailing space. Emails are trimmed and lowercased during seeding and on every customer lookup. Order references are also normalized with `.trim().toUpperCase()`.
2. **Weekend receipt (`PT-1006`):** Received Saturday `2027-01-02`. Because Day 1 is the first working day (Mon–Fri) *after* receipt, Day 1 is Monday `2027-01-04`, giving a 10-working-day due date of Friday `2027-01-15`.
3. **UTC date-only storage:** `receivedOn`, `stageSince`, and `neededBy` are stored as `"YYYY-MM-DD"` strings and computed strictly in UTC (`Date.UTC`). This avoids IST/UTC midnight off-by-one bugs across machines.
4. **Possible duplicates (`PT-1007` and `PT-1008`):** Both share the same customer, email, service, `receivedOn`, and `neededBy`. Neither record is dropped or merged silently; the API flags both with `possibleDuplicate: true` and the Ops UI displays a badge so staff can verify before processing twice.
5. **Legacy hold with missing reason (`PT-1009`):** Already `ON_HOLD` with `holdReason: null`. The seed preserves it and displays `"No reason recorded (legacy)"`, while `POST /api/orders/[id]/transition` strictly rejects any *new* `HOLD` request without a non-empty trimmed reason (`400 Bad Request`).
6. **SLA clock while on hold:** The due date stays anchored to `receivedOn` rather than pausing silently. That keeps forgotten holds like `PT-1009` (9 working days stuck without a reason) visible in the Late count instead of disappearing off ops' radar.
7. **Customer `neededBy` vs. SLA (`PT-1007`, `PT-1008`, `PT-1011`):** `neededBy` never overwrites the standard SLA due date. When `neededBy < dueDate`, Ops sees a `NeededBy conflict` badge and triage boosts the order so staff can set expectations early (for example, `PT-1011` is a 10-wd police certificate requested within 3 wd).
8. **Delivered orders (`PT-1005`):** Never flagged Late or At Risk, even when delivered after their SLA due date.
9. **Customer privacy & redaction:** `POST /api/status` returns a generic `404` (`"No order found matching that reference and email."`) whether the reference is missing or the email mismatches, preventing reference enumeration. The DTO in `src/lib/customerView.ts` strips `isLate`, `isAtRisk`, `daysUntilDue`, `actorName`, `possibleDuplicate`, `neededByConflict`, triage scores/reasons, raw history, and internal `holdReason` text.

---

## Part 2: "Today's Top 10 (9 AM Queue)"

**How it picks and why:**
`src/lib/triage.ts` excludes `DELIVERED` orders and scores open orders by **urgency × actionability today**. Late and at-risk orders get the highest base score. Within those, stages ops can move immediately rank higher (`ISSUED` gets the top quick-win boost, then `DOCS_CHECKED` and `RECEIVED`) than waiting stages (`SUBMITTED`, `ON_HOLD`). Two exceptions keep silent bottlenecks visible: `SUBMITTED` orders waiting ≥5 working days get a chase boost, and `ON_HOLD` orders stuck ≥5 working days or missing a reason (`PT-1009`) surface as `FOLLOW_UP`. Tight or impossible `neededBy` dates also add weight, with reason chips explaining every pick.

**One case where it would pick badly:**
Duplicates aren't collapsed yet, so `PT-1007` and `PT-1008` both take Top 10 slots (#6 and #7) even though ops should review them together. It also ignores real-world stakes outside the data (like an urgent flight/visa deadline).

**What I'd ask her before building more:**
1. Do stages take equal effort?
2. Is `neededBy` a hard travel/visa deadline or a preference?
3. Should `ON_HOLD` pause the SLA clock?

---

## API Overview

| Endpoint | Purpose |
| --- | --- |
| `GET /api/orders` | List enriched orders with optional `stage`, `status` (`late` \| `at_risk` \| `on_track`), and `view` (`all` \| `top10`). |
| `POST /api/orders/[id]/transition` | Server-enforced `ADVANCE`, `HOLD`, or `RESUME`. Runs Zod + `validateTransition()` and updates `Order` + creates `OrderHistory` inside `prisma.$transaction`. |
| `GET /api/orders/[id]/history` | Returns audit history entries for an order, newest first. |
| `POST /api/status` | Customer lookup by normalized `reference` + `email`. Returns redacted DTO or generic `404`. |

### Architecture Highlights
- Pure, framework-free domain modules in `src/lib/` (`config.ts`, `workingDays.ts`, `stateMachine.ts`, `triage.ts`, `customerView.ts`) make rules fast to unit-test and easy to modify live.
- Database layer (`prisma/schema.prisma`, `prisma/seed.ts`, `src/lib/prisma.ts`) uses Prisma + SQLite; switching to PostgreSQL only requires updating `provider` and `url` in `schema.prisma`.

---

## New Tool I Learned: Prisma ORM

- **Why I picked it:** Prisma is part of Globeia's real stack and was highlighted in the prompt. Pairing it with SQLite let me learn type-safe schema modeling, seeding, and transactions without forcing reviewers to spin up Docker or PostgreSQL.
- **How I learned it:** Official Prisma docs and hands-on iteration—defining `Order` and `OrderHistory` in `schema.prisma`, writing an idempotent `upsert` seed script, and reading/mutating rows atomically inside `prisma.$transaction`.
- **One thing that confused me:** At first I expected `prisma db push` to be enough during Next.js hot reloads, and I ran into why Next.js apps need a `globalThis` singleton in `src/lib/prisma.ts` to avoid creating new `PrismaClient` instances on every reload in development. Pinning Prisma 6 also saved setup friction so `url = "file:./dev.db"` works directly in `schema.prisma` without requiring an extra `.env` file.

---

## How I Used AI

- **What AI helped with:** Generating initial Next.js/Tailwind boilerplate, drafting `src/components/OpsDashboard.tsx` and `CustomerStatusPortal.tsx`, structuring unit/integration tests, and reviewing edge cases in `data/orders.json`.
- **What I checked personally:** Verified all 12 sample orders' day-of-week and working-day due dates independently, reviewed every rule in `src/lib/stateMachine.ts` and `src/lib/customerView.ts`, ran `tsc --noEmit`, `eslint`, `npm test` (27 tests), `npm run build`, and tested invalid API transitions directly against the running server.
- **One thing it got wrong / I changed:** In `src/lib/customerView.ts`, TypeScript failed to narrow `order.stage` through a separate `const isOnHold = order.stage === "ON_HOLD"` variable, so I changed the ternary to check `order.stage === "ON_HOLD"` inline. I also kept the SLA calculation anchored to `receivedOn` for holds instead of hiding overdue holds, and ensured `PT-1007`/`PT-1008` stay flagged rather than deduplicated during seeding.

---

## What's Unfinished, Next Steps & Time Spent

**Unfinished / Next steps:**
- No authentication or role-based access (typed operator name only, as requested).
- Moving from SQLite to PostgreSQL and adding proper Prisma migrations for production deployments.
- Deduplicating or grouping suspected duplicate orders in the Top 10 queue so one customer pair doesn't occupy two slots.
- Adding a configurable option to track paused hold durations separately from active SLA time.
- Customer notifications (e.g., via BullMQ + Redis) on stage transitions and stale-hold reminders.
- Pagination/search for larger order volumes.

**Roughly how long I spent:** ~5–6 hours *(update this with your exact total before submitting)*.
