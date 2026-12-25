import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { caughtOperands, keepCaughtArgument, takeCaughtArgument } from "../../src/engine/caughtArgument.ts";
import { enterReadAheadArgument, leaveReadAheadArgument, peekSingleReadAhead, readAheadKey } from "../../src/engine/readAheadValues.ts";
import type { ArrayOperand } from "../../src/engine/arrayExpression.ts";
import { invalidRefError } from "../../src/engine/formulaError.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";

const CELL = { row: 4, col: 0 };
const REF = spreadsheetError("#REF!");
const keyOf = (name: string, args: readonly string[]): string => readAheadKey(`CAUGHT ${name}`, args, 0);
const FIRST = "INDEX(A1:A4,IF(RAND()>0.2,9,1))";
const CATCHER = `IFERROR(${FIRST},1)`;
const ARGS = [FIRST, "1"];

/** `read` inside the reader scope of `argument` for `cell`, closed however `read` ends. */
function within<T>(cell: { row: number; col: number } | undefined, argument: string, read: () => T): T {
  enterReadAheadArgument(cell, argument);
  try {
    return read();
  } finally {
    leaveReadAheadArgument();
  }
}

const keep = (name: string, args: string[], text: string, attempted: Parameters<typeof keepCaughtArgument>[2]): void =>
  keepCaughtArgument(CELL, { name, args, text }, attempted);

describe("keepCaughtArgument and takeCaughtArgument", () => {
  it("hand a catcher's first reference call's one value, an error value included, to that catcher once", () => {
    within(CELL, CATCHER, () => {
      keep("IFERROR", ARGS, CATCHER, { value: REF });
      assert.deepEqual(takeCaughtArgument(CELL, "iferror", ARGS), { value: REF });
      assert.equal(takeCaughtArgument(CELL, "IFERROR", ARGS), undefined);
      keep("IFNA", ["OFFSET(A1,1,0)", "1"], "IFNA(OFFSET(A1,1,0),1)", { value: 2 });
      assert.deepEqual(takeCaughtArgument(CELL, "IFNA", ["OFFSET(A1,1,0)", "1"]), undefined);
    });
    within(CELL, "IFNA(OFFSET(A1,1,0),1)", () => {
      keep("IFNA", [" OFFSET(A1,1,0) ", "1"], "IFNA(OFFSET(A1,1,0),1)", { value: 2 });
      assert.deepEqual(takeCaughtArgument(CELL, "IFNA", ["OFFSET(A1,1,0)", "1"]), { value: 2 });
    });
  });

  it("keep nothing for another function, another first argument, a table, a failure thrown, another scope or cell", () => {
    const refused: readonly (readonly [string, string[], Parameters<typeof keepCaughtArgument>[2]])[] = [
      ["IF", ARGS, { value: 1 }],
      ["IFERROR", ["INDEX(A1:A4,1)+0", "1"], { value: 1 }],
      ["IFERROR", ["(INDEX(A1:A4,1))", "1"], { value: 1 }],
      ["IFERROR", ["SUM(A1:A4)", "1"], { value: 1 }],
      ["IFERROR", ARGS, { value: [[1, 2]] }],
      ["IFERROR", ARGS, { thrown: invalidRefError("A9") }],
    ];
    refused.forEach(([name, args, attempted]) => {
      const text = `${name}(${args.join(",")})`;
      within(CELL, text, () => {
        keep(name, args, text, attempted);
        assert.equal(peekSingleReadAhead(CELL, keyOf(name, args)), undefined, text);
      });
    });
    within(CELL, CATCHER, () => {
      keep("IFERROR", ARGS, `IFNA(${FIRST},1)`, { value: 1 });
      keepCaughtArgument({ row: 0, col: 0 }, { name: "IFERROR", args: ARGS, text: CATCHER }, { value: 1 });
      assert.equal(peekSingleReadAhead(CELL, keyOf("IFERROR", ARGS)), undefined);
    });
  });
});

describe("keepCaughtArgument's fallback", () => {
  const FALLBACKS_PLAIN = ["1", "-1.5", "2.", ".5", "1E3", "TRUE", ""];
  const FALLBACKS_OTHER = ["{1;2}", "A3", '"t"', "INDEX(A1:A4,1)", "SEQUENCE(2)", "Missing!A1", "1.2.3", `${"9".repeat(5000)}x`];
  const kept = (fallback: string, value: Parameters<typeof keepCaughtArgument>[2]) =>
    within(CELL, CATCHER, () => {
      keep("IFERROR", [FIRST, fallback], CATCHER, value);
      return takeCaughtArgument(CELL, "IFERROR", [FIRST, fallback]);
    });

  it("keeps a first argument the catcher answers itself, a value no error, before any fallback", () => {
    [...FALLBACKS_PLAIN, ...FALLBACKS_OTHER].forEach((fallback) => {
      assert.deepEqual(kept(fallback, { value: 1 }), { value: 1 }, fallback);
      assert.deepEqual(kept(fallback, { value: "t" }), { value: "t" }, fallback);
    });
  });

  it("keeps an error, or text spelling one, only before a number or logical literal, or a fallback left out", () => {
    FALLBACKS_PLAIN.forEach((fallback) => assert.deepEqual(kept(fallback, { value: REF }), { value: REF }, fallback));
    FALLBACKS_OTHER.forEach((fallback) => {
      assert.equal(kept(fallback, { value: REF }), undefined, fallback);
      assert.equal(kept(fallback, { value: "#N/A" }), undefined, fallback);
    });
  });
});

describe("caughtOperands", () => {
  const operand = (text: string, start: number, kind: ArrayOperand["kind"] = "call"): ArrayOperand => ({ kind, start, end: start + text.length, text });

  it("hands the kept evaluation to the operand that is the whole first argument, and leaves it kept", () => {
    within(CELL, CATCHER, () => {
      keep("IFERROR", ARGS, CATCHER, { value: 3 });
      const operands = [operand(FIRST, 8), operand("1", 8 + FIRST.length + 1, "constant")];
      assert.deepEqual(caughtOperands(CELL, CATCHER, operands), [3, undefined]);
      assert.deepEqual(caughtOperands(CELL, ` ${CATCHER}`, [operand(FIRST, 9)]), [3]);
      assert.deepEqual(caughtOperands(CELL, CATCHER, [operand("RAND()", 23)]), [undefined]);
      assert.deepEqual(takeCaughtArgument(CELL, "IFERROR", ARGS), { value: 3 });
      assert.equal(caughtOperands(CELL, CATCHER, operands), undefined);
    });
  });

  it("hands nothing to a call that is no catcher, or with nothing kept", () => {
    within(CELL, CATCHER, () => {
      assert.equal(caughtOperands(CELL, CATCHER, [operand(FIRST, 8)]), undefined);
      assert.equal(caughtOperands(CELL, `SUM(${FIRST})`, [operand(FIRST, 4)]), undefined);
      assert.equal(caughtOperands(CELL, "IFERROR(", []), undefined);
    });
  });
});
