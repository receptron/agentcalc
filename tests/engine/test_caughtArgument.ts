import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { caughtOperands, keepCaughtArgument, takeCaughtArgument } from "../../src/engine/caughtArgument.ts";
import { enterReadAheadArgument, leaveReadAheadArgument } from "../../src/engine/readAheadValues.ts";
import type { ArrayOperand } from "../../src/engine/arrayExpression.ts";
import { invalidRefError } from "../../src/engine/formulaError.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";

const CELL = { row: 4, col: 0 };
const REF = spreadsheetError("#REF!");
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
    within(CELL, CATCHER, () => {
      keep("IF", ARGS, CATCHER, { value: 1 });
      keep("IFERROR", ["INDEX(A1:A4,1)+0", "1"], CATCHER, { value: 1 });
      keep("IFERROR", ["(INDEX(A1:A4,1))", "1"], CATCHER, { value: 1 });
      keep("IFERROR", ["SUM(A1:A4)", "1"], CATCHER, { value: 1 });
      keep("IFERROR", ARGS, CATCHER, { value: [[1, 2]] });
      keep("IFERROR", ARGS, CATCHER, { thrown: invalidRefError("A9") });
      keep("IFERROR", ARGS, `IFNA(${FIRST},1)`, { value: 1 });
      keepCaughtArgument({ row: 0, col: 0 }, { name: "IFERROR", args: ARGS, text: CATCHER }, { value: 1 });
      ["IF", "IFERROR"].forEach((name) => assert.equal(takeCaughtArgument(CELL, name, ARGS), undefined, name));
      assert.equal(takeCaughtArgument(CELL, "IFERROR", ["INDEX(A1:A4,1)+0", "1"]), undefined);
    });
    within(undefined, CATCHER, () => keepCaughtArgument(undefined, { name: "IFERROR", args: ARGS, text: CATCHER }, { value: 1 }));
    assert.equal(takeCaughtArgument(CELL, "IFERROR", ARGS), undefined);
  });
});

describe("keepCaughtArgument's fallback", () => {
  it("keeps the first argument only before a number or logical literal, or a fallback left out", () => {
    ["1", "-1.5", "2.", ".5", "1E3", "TRUE", ""].forEach((fallback) =>
      within(CELL, CATCHER, () => {
        keep("IFERROR", [FIRST, fallback], CATCHER, { value: 1 });
        assert.deepEqual(takeCaughtArgument(CELL, "IFERROR", [FIRST, fallback]), { value: 1 }, fallback);
      }),
    );
    ["{1;2}", "A3", '"t"', "INDEX(A1:A4,1)", "SEQUENCE(2)", "Missing!A1", "1.2.3", `${"9".repeat(5000)}x`].forEach((fallback) =>
      within(CELL, CATCHER, () => {
        keep("IFERROR", [FIRST, fallback], CATCHER, { value: 1 });
        assert.equal(takeCaughtArgument(CELL, "IFERROR", [FIRST, fallback]), undefined, fallback);
      }),
    );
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
