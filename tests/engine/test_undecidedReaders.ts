import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { enterUndecidingReader, isUndecidedArgument, leaveUndecidingReader, type ReaderCell } from "../../src/engine/undecidedReaders.ts";

const CALL = "SMALL(IF(RAND()<0.5,{1;2},{3;4}),SORT(1+0*RAND()))";
const OPEN_IN: ReaderCell = { sheet: "F", row: 0, col: 0 };

/** Whether `CALL` is undecided in `cell` while a reader holding it is open in `OPEN_IN`. */
function undecidedIn(cell: ReaderCell): boolean {
  const opened = enterUndecidingReader(`IF(TRUE,B1,"${CALL}")`, OPEN_IN);
  try {
    return isUndecidedArgument(CALL, cell);
  } finally {
    if (opened) leaveUndecidingReader();
  }
}

describe("undecidedReaders", () => {
  it("leaves a call undecided in the cell its reader is open in", () => {
    assert.equal(undecidedIn(OPEN_IN), true);
  });

  it("decides it in any cell differing by sheet, row or column", () => {
    [{ ...OPEN_IN, sheet: "D" }, { ...OPEN_IN, row: 1 }, { ...OPEN_IN, col: 1 }, {}].forEach((cell) =>
      assert.equal(undecidedIn(cell), false, JSON.stringify(cell)),
    );
  });

  it("decides it again once the reader is left", () => {
    undecidedIn(OPEN_IN);
    assert.equal(isUndecidedArgument(CALL, OPEN_IN), false);
  });

  it("opens no reader for a formula that is not one call", () => {
    assert.equal(enterUndecidingReader(`${CALL}+1`, OPEN_IN), false);
    assert.equal(isUndecidedArgument(CALL, OPEN_IN), false);
  });
});
