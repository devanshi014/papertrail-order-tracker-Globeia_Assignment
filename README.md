# PaperTrail

Order-tracking app for document services (police certificates, apostilles, and fingerprinting), built for the Globeia engineering internship take-home task.

- **Operations dashboard (`/`)**: tracks working-day due dates, flags late and at-risk orders, supports stage/status filters, enforces lifecycle moves on the server, logs change history, and includes a **Today's Top 10 (9 AM Queue)** view for Part 2.
- **Customer status page (`/status`)**: customers enter their order reference and email to check where their order is in plain English, without seeing internal ops data.

## Run locally (3 commands)

Needs Node.js 20+ and npm. SQLite (`prisma/dev.db`) is configured directly in `prisma/schema.prisma`, so there is no Docker, Postgres, or `.env` setup needed.

```bash
npm install
npm run setup
npm run dev
```

Then open:
- `http://localhost:3000` (ops dashboard)
- `http://localhost:3000/status` (customer status page)

Other useful commands:
- `npm test` runs the Vitest unit and API route tests.
- `npm run build` runs the production build.
- `npm run setup` resets and re-seeds the SQLite database (`prisma generate && prisma db push --force-reset && tsx prisma/seed.ts`).
- To change "today", edit `TODAY` in `src/lib/config.ts` or set `PAPERTRAIL_TODAY=YYYY-MM-DD` (default is `2027-01-11`).

## Choices where rules or data were unclear

1. **Messy email (`PT-1003`)**: `"Mei.Tanaka@Example.com "` has mixed casing and a trailing space. Emails are trimmed and lowercased during seeding and on lookup; references are trimmed and uppercased too.
2. **Weekend receipt (`PT-1006`)**: Received on Saturday `2027-01-02`. Since Day 1 is the first working day after receipt, Day 1 is Monday `2027-01-04`, so a 10-working-day police certificate is due Friday `2027-01-15`.
3. **Date handling**: `receivedOn`, `stageSince`, and `neededBy` are stored as `"YYYY-MM-DD"` strings and calculated using `Date.UTC`. That avoids IST/UTC midnight shifts making orders appear a day off on another machine.
4. **Possible duplicates (`PT-1007` and `PT-1008`)**: Same customer, email, service, `receivedOn`, and `neededBy`. I kept both rows instead of dropping one, and flagged both as `Possible duplicate` so ops can check with the customer first.
5. **On hold with no reason (`PT-1009`)**: Already `ON_HOLD` with `holdReason: null` in the sample file. The seed keeps it and the UI shows `"No reason recorded (legacy)"`, while the API rejects any *new* `HOLD` without a non-empty trimmed reason (`400`).
6. **SLA clock while on hold**: I kept the due date tied to `receivedOn` instead of pausing it automatically. That way forgotten holds like `PT-1009` (stuck 9 working days without a reason) stay visible in the Late list instead of dropping off the dashboard.
7. **Customer `neededBy` vs SLA (`PT-1007`, `PT-1008`, `PT-1011`)**: `neededBy` never replaces the service due date. If `neededBy < dueDate`, ops gets a `NeededBy conflict` badge and triage bumps it up so someone contacts the customer early (`PT-1011` asks for a 10-day police certificate in 3 working days).
8. **Delivered orders (`PT-1005`)**: Never shown as Late or At Risk, even when delivered after the due date.
9. **Customer lookup privacy**: `POST /api/status` returns the same `404` message (`"No order found matching that reference and email."`) whether the reference doesn't exist or the email doesn't match. The DTO in `src/lib/customerView.ts` strips `isLate`, `isAtRisk`, `daysUntilDue`, `actorName`, `possibleDuplicate`, `neededByConflict`, triage info, history, and internal `holdReason` text.

## Part 2: "Today's Top 10 (9 AM Queue)"

**How it picks and why:**
`src/lib/triage.ts` skips `DELIVERED` orders and scores open orders on urgency plus whether ops can act on them today. Late and at-risk orders get the highest base score. Stages the team can move right now score higher (`ISSUED` gets the biggest quick-win boost, then `DOCS_CHECKED` and `RECEIVED`) than waiting stages (`SUBMITTED`, `ON_HOLD`). To stop silent bottlenecks from hiding, `SUBMITTED` orders waiting 5+ working days get a chase boost, and `ON_HOLD` orders stuck 5+ working days or missing a reason (`PT-1009`) surface as `FOLLOW_UP`. Tight or impossible `neededBy` dates add weight, and each row shows why it ranked there.

**Where it picks badly:**
It doesn't group duplicates yet, so `PT-1007` and `PT-1008` both take Top 10 spots (#6 and #7) even though one check covers both. It also can't know stakes outside the database, like a customer flying out next week.

**What I'd ask her before building more:**
1. Do all stages take roughly the same effort?
2. Is `neededBy` a hard visa/travel deadline or just a preference?
3. Should `ON_HOLD` pause the SLA clock?

## API routes

- `GET /api/orders`: returns enriched orders and summary counts. Supports `stage`, `status` (`late` | `at_risk` | `on_track`), and `view` (`all` | `top10`).
- `POST /api/orders/[id]/transition`: validates `ADVANCE`, `HOLD`, or `RESUME` with Zod and `validateTransition()`. Reads the order, updates it, and writes an `OrderHistory` row inside a single `prisma.$transaction`.
- `GET /api/orders/[id]/history`: returns history entries for an order, newest first.
- `POST /api/status`: normalizes `reference` + `email` and returns the redacted customer DTO or a generic `404`.

All business rules live as plain TypeScript in `src/lib/` (`config.ts`, `workingDays.ts`, `stateMachine.ts`, `triage.ts`, `customerView.ts`) with no React, Next.js, or Prisma imports so they are straightforward to test and tweak.

## New tool: Prisma

- **Why Prisma**: It is part of Globeia's stack and was listed in the prompt. Using it with SQLite meant I could try schema modeling, upserts, and transactions without making reviewers install Postgres or Docker.
- **How I learned it**: Mostly from the Prisma quickstart and docs as I built the schema, `prisma/seed.ts`, and the transition transaction.
- **One thing that confused me**: Keeping `prisma generate` and `prisma db push` straight. When I edited the schema early on, I expected the database push alone to match everything in TypeScript, until I understood `generate` rebuilds `@prisma/client`. Also, Next.js dev hot reload requires a `globalThis` singleton in `src/lib/prisma.ts` so you don't create new client instances on every reload. I pinned Prisma 6 so `url = "file:./dev.db"` works straight inside `schema.prisma` with no `.env` file.

## How I used AI

- **What it did**: Helped scaffold the Next.js/Tailwind setup, draft the dashboard and status page components, write repetitive test boilerplate, and sanity-check the sample data edge cases.
- **What I checked**: Double-checked the calendar day-of-week and working-day due dates for all 12 orders with a quick Node script, walked through `src/lib/stateMachine.ts` and `src/lib/customerView.ts`, ran `tsc --noEmit`, `npm run lint`, `npm test` (27 passing), `npm run build`, and hit the running API with invalid `HOLD` and wrong-email requests.
- **What it got wrong / what I changed**: In `src/lib/customerView.ts`, TypeScript didn't narrow `order.stage` through `const isOnHold = order.stage === "ON_HOLD"`, so I checked `order.stage === "ON_HOLD"` directly in the ternary. I also chose to keep `receivedOn` as the SLA anchor for on-hold orders instead of pausing them, and kept `PT-1007` and `PT-1008` separate and flagged rather than silently deduplicating them.

## What's unfinished & next steps

- No login or role-based access (typed operator name only, as specified).
- Still on SQLite rather than PostgreSQL with versioned Prisma migrations.
- Duplicate pairs aren't grouped in the Top 10 queue yet.
- No separate tracking for paused hold duration if ops ever wants SLA clocks paused.
- No automated email notifications when a stage changes or a hold goes stale (something BullMQ + Redis would fit well).
- No search or pagination for much larger queues.

**Time spent:** roughly 5.5 hours.
