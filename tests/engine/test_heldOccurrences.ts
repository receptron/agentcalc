import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  committedOccurrence,
  committedReference,
  occurrenceNumber,
  releaseOccurrence,
  reserveReference,
  writesOccurrenceAt,
} from "../../src/engine/heldOccurrences.ts";
import { withHoldingScope, withReferenceHoldings } from "../../src/engine/functions/let-lambda.ts";
import { divZeroError } from "../../src/engine/formulaError.ts";
import { blankedLiterals } from "../../src/engine/percentOperator.ts";

/** A resolver answering `text`, and how often it was called. */
function counted(text: string): { resolve: () => string; calls: () => number } {
  const made = { calls: 0 };
  return {
    resolve: () => {
      made.calls += 1;
      return text;
    },
    calls: () => made.calls,
  };
}

const FIRST_ID = 900_001;
const SECOND_ID = 900_002;

describe("a held reference", () => {
  it("is resolved only when read, and once however often it is read", () => {
    const resolver = counted("A2");
    const token = reserveReference(FIRST_ID, resolver.resolve);
    assert.equal(token, `LET.VALUE(-${FIRST_ID})`);
    assert.equal(resolver.calls(), 0);
    assert.equal(committedReference(token), "A2");
    assert.equal(committedReference(`(${token})`), "A2");
    assert.equal(resolver.calls(), 1);
    releaseOccurrence(FIRST_ID);
  });

  it("keeps two written alike apart", () => {
    const [first, second] = [counted("A1"), counted("A2")];
    reserveReference(FIRST_ID, first.resolve);
    reserveReference(SECOND_ID, second.resolve);
    assert.deepEqual([committedOccurrence(SECOND_ID), committedOccurrence(FIRST_ID), committedOccurrence(SECOND_ID)], ["A2", "A1", "A2"]);
    assert.deepEqual([first.calls(), second.calls()], [1, 1]);
    [FIRST_ID, SECOND_ID].forEach(releaseOccurrence);
  });

  it("keeps an error it resolves to, or a formula failure thrown resolving it, without resolving again", () => {
    const failing = { calls: 0 };
    reserveReference(FIRST_ID, () => {
      failing.calls += 1;
      throw divZeroError();
    });
    assert.deepEqual([committedOccurrence(FIRST_ID), committedOccurrence(FIRST_ID), failing.calls], ["#DIV/0!", "#DIV/0!", 1]);
    const erring = counted("#REF!");
    reserveReference(SECOND_ID, erring.resolve);
    assert.deepEqual([committedOccurrence(SECOND_ID), committedOccurrence(SECOND_ID), erring.calls()], ["#REF!", "#REF!", 1]);
    [FIRST_ID, SECOND_ID].forEach(releaseOccurrence);
  });

  it("passes on any other failure and is then released", () => {
    reserveReference(FIRST_ID, () => {
      throw new RangeError("boom");
    });
    assert.throws(() => committedOccurrence(FIRST_ID), RangeError);
    assert.equal(committedOccurrence(FIRST_ID), "#REF!");
  });

  it("is #REF! once released, or when read again while it is being resolved", () => {
    const inner = { read: "" };
    reserveReference(FIRST_ID, () => {
      inner.read = committedOccurrence(FIRST_ID);
      return "A1";
    });
    assert.deepEqual([committedOccurrence(FIRST_ID), inner.read], ["A1", "#REF!"]);
    releaseOccurrence(FIRST_ID);
    assert.equal(committedOccurrence(FIRST_ID), "#REF!");
  });
});

describe("the text of a held reference", () => {
  it("is read only whole, with its number below zero", () => {
    assert.equal(occurrenceNumber(" ( LET.VALUE( -7 ) ) "), 7);
    assert.equal(occurrenceNumber("let.value(-12)"), 12);
    ["LET.VALUE(7)", "LET.VALUE(-7)+1", "LET.VALUE(-x)", "MY.LET.VALUE(-7)", ""].forEach((text) => assert.equal(occurrenceNumber(text), null, text));
    assert.equal(committedReference("A1"), null);
  });

  it("is found where it is written, outside text literals", () => {
    const formula = 'SUM(LET.VALUE(-3),"LET.VALUE(-4)")';
    const blanked = blankedLiterals(formula);
    assert.equal(writesOccurrenceAt(blanked, formula.indexOf("LET")), true);
    assert.equal(writesOccurrenceAt(blanked, formula.lastIndexOf("LET")), false);
    assert.equal(writesOccurrenceAt("LET.VALUE(3)", 0), false);
  });
});

describe("a holding scope", () => {
  it("releases the references it held, when it answers and when it throws", () => {
    const held: string[] = [];
    withReferenceHoldings((reserve) => {
      held.push(reserve(() => "A1"));
      return 0;
    });
    assert.throws(() =>
      withReferenceHoldings((reserve) => {
        held.push(reserve(() => "A2"));
        throw new RangeError("boom");
      }),
    );
    held.forEach((token) => assert.equal(committedReference(token), "#REF!"));
  });

  it("leaves an outer reference readable inside an inner scope, a value held there a number of its own", () => {
    const seen: (string | number | null)[] = [];
    withReferenceHoldings((reserve) => {
      const token = reserve(() => "B2");
      return withHoldingScope((holdValue) => {
        const value = holdValue(5);
        seen.push(committedReference(token), occurrenceNumber(value), value === token ? "same" : "apart");
        return 0;
      });
    });
    assert.deepEqual(seen, ["B2", null, "apart"]);
  });

  it("keeps an outer reference unread through the release of inner scopes, each holding a number of its own", () => {
    const seen: (string | null)[] = [];
    withReferenceHoldings((reserve) => {
      const token = reserve(() => "B2");
      withHoldingScope((holdValue) => {
        holdValue(5);
        return 0;
      });
      withReferenceHoldings((innerReserve) => {
        seen.push(committedReference(innerReserve(() => "C3")));
        return 0;
      });
      seen.push(committedReference(token));
      return 0;
    });
    assert.deepEqual(seen, ["C3", "B2"]);
  });
});
