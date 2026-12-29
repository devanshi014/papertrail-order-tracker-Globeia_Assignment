import { describe, expect, it } from "vitest";
import { validateTransition } from "../src/lib/stateMachine";

describe("validateTransition", () => {
  it("advances strictly one stage at a time across the full happy path", () => {
    const sequence = [
      ["RECEIVED", "DOCS_CHECKED"],
      ["DOCS_CHECKED", "SUBMITTED"],
      ["SUBMITTED", "ISSUED"],
      ["ISSUED", "DELIVERED"],
    ] as const;

    for (const [from, to] of sequence) {
      const result = validateTransition(
        { stage: from, heldFrom: null, holdReason: null },
        { action: "ADVANCE", actorName: "  Devanshi  " },
      );
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.nextState.stage).toBe(to);
        expect(result.nextState.actorName).toBe("Devanshi");
      }
    }
  });

  it("rejects empty or whitespace-only actorName on any transition", () => {
    const result = validateTransition(
      { stage: "RECEIVED", heldFrom: null, holdReason: null },
      { action: "ADVANCE", actorName: "   " },
    );
    expect(result).toEqual({
      ok: false,
      error: "Operator name is required to record this change.",
      statusCode: 400,
    });
  });

  it("rejects ADVANCE on DELIVERED and ON_HOLD orders", () => {
    const delivered = validateTransition(
      { stage: "DELIVERED", heldFrom: null, holdReason: null },
      { action: "ADVANCE", actorName: "Devanshi" },
    );
    expect(delivered.ok).toBe(false);
    if (!delivered.ok) expect(delivered.statusCode).toBe(409);

    const onHold = validateTransition(
      { stage: "ON_HOLD", heldFrom: "RECEIVED", holdReason: "Blur" },
      { action: "ADVANCE", actorName: "Devanshi" },
    );
    expect(onHold.ok).toBe(false);
    if (!onHold.ok) expect(onHold.statusCode).toBe(409);
  });

  it("places eligible orders ON_HOLD with trimmed reason and saves heldFrom", () => {
    const result = validateTransition(
      { stage: "DOCS_CHECKED", heldFrom: null, holdReason: null },
      { action: "HOLD", actorName: "Devanshi", reason: "  Missing signature  " },
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.nextState.stage).toBe("ON_HOLD");
      expect(result.nextState.heldFrom).toBe("DOCS_CHECKED");
      expect(result.nextState.holdReason).toBe("Missing signature");
    }
  });

  it("rejects HOLD on DELIVERED, already ON_HOLD, or without a non-empty reason", () => {
    const delivered = validateTransition(
      { stage: "DELIVERED", heldFrom: null, holdReason: null },
      { action: "HOLD", actorName: "Devanshi", reason: "Some reason" },
    );
    expect(delivered.ok).toBe(false);
    if (!delivered.ok) expect(delivered.statusCode).toBe(409);

    const alreadyHeld = validateTransition(
      { stage: "ON_HOLD", heldFrom: "RECEIVED", holdReason: "Existing" },
      { action: "HOLD", actorName: "Devanshi", reason: "Another reason" },
    );
    expect(alreadyHeld.ok).toBe(false);
    if (!alreadyHeld.ok) expect(alreadyHeld.statusCode).toBe(409);

    const blankReason = validateTransition(
      { stage: "RECEIVED", heldFrom: null, holdReason: null },
      { action: "HOLD", actorName: "Devanshi", reason: "   " },
    );
    expect(blankReason.ok).toBe(false);
    if (!blankReason.ok) expect(blankReason.statusCode).toBe(400);
  });

  it("resumes ON_HOLD order back to heldFrom and clears hold fields", () => {
    const result = validateTransition(
      { stage: "ON_HOLD", heldFrom: "DOCS_CHECKED", holdReason: null },
      { action: "RESUME", actorName: "Devanshi" },
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.nextState.stage).toBe("DOCS_CHECKED");
      expect(result.nextState.heldFrom).toBeNull();
      expect(result.nextState.holdReason).toBeNull();
    }
  });

  it("rejects RESUME when not ON_HOLD or when heldFrom is missing/invalid", () => {
    const notHeld = validateTransition(
      { stage: "SUBMITTED", heldFrom: null, holdReason: null },
      { action: "RESUME", actorName: "Devanshi" },
    );
    expect(notHeld.ok).toBe(false);
    if (!notHeld.ok) expect(notHeld.statusCode).toBe(409);

    const corruptedHold = validateTransition(
      { stage: "ON_HOLD", heldFrom: null, holdReason: "Legacy" },
      { action: "RESUME", actorName: "Devanshi" },
    );
    expect(corruptedHold.ok).toBe(false);
    if (!corruptedHold.ok) expect(corruptedHold.statusCode).toBe(409);
  });
});
