import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  enterReadAheadArgument,
  enterReadAheadArgumentOf,
  keepReadAhead,
  leaveReadAheadArgument,
  leaveReadAheadArgumentHanding,
  readAheadKey,
  readsArgument,
  takeReadAhead,
} from "../../src/engine/readAheadValues.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";

const CALL = "INDEX((A1,A2),{1,2},1,IF(RAND()<0.5,1,2))";
/** `read` inside the scope of a reader's argument, closed however `read` ends. */
function withinArgument<T>(cell: { row: number; col: number } | undefined, argument: string, read: () => T): T {
  enterReadAheadArgument(cell, argument);
  try {
    return read();
  } finally {
    leaveReadAheadArgument();
  }
}

const key = readAheadKey("index", ["(A1,A2)", " {1,2}", "1", "IF(RAND()<0.5,1,2) "], 3);

describe("values read ahead for a reader's argument", () => {
  it("are taken once each, earliest first", () => {
    const cell = { row: 0, col: 0 };
    withinArgument(cell, CALL, () => {
      keepReadAhead(cell, key, 1, CALL);
      keepReadAhead(cell, key, "x", CALL);
      assert.deepEqual(takeReadAhead(cell, key), { value: 1 });
      assert.deepEqual(takeReadAhead(cell, key), { value: "x" });
      assert.equal(takeReadAhead(cell, key), undefined);
    });
  });

  it("keep an error, a logical and empty text as values", () => {
    const cell = { row: 1, col: 0 };
    withinArgument(cell, CALL, () => {
      [spreadsheetError("#REF!"), false, ""].forEach((value) => keepReadAhead(cell, key, value, CALL));
      assert.deepEqual(takeReadAhead(cell, key), { value: spreadsheetError("#REF!") });
      assert.deepEqual(takeReadAhead(cell, key), { value: false });
      assert.deepEqual(takeReadAhead(cell, key), { value: "" });
    });
  });

  it("are kept only where the argument is the call itself, case and spaces aside", () => {
    const cell = { row: 2, col: 0 };
    const keptFor = (argument: string): { value: unknown } | undefined =>
      withinArgument(cell, argument, () => {
        keepReadAhead(cell, key, 1, CALL);
        return takeReadAhead(cell, key);
      });
    assert.deepEqual(keptFor(` ${CALL.toLowerCase().replace(",1,", ", 1, ")} `), { value: 1 });
    assert.equal(keptFor(`IF(TRUE,${CALL})`), undefined);
    assert.equal(keptFor(`(${CALL})`), undefined);
    assert.equal(keptFor(`${CALL}+0`), undefined);
  });
});

describe("the scope of a reader's argument", () => {
  it("is the only one taken from: a scope inside it takes nothing, and its values are gone once it ends", () => {
    const cell = { row: 3, col: 0 };
    withinArgument(cell, CALL, () => {
      keepReadAhead(cell, key, 1, CALL);
      assert.equal(
        withinArgument(cell, CALL, () => takeReadAhead(cell, key)),
        undefined,
      );
      assert.deepEqual(takeReadAhead(cell, key), { value: 1 });
      keepReadAhead(cell, key, 2, CALL);
    });
    assert.equal(
      withinArgument(cell, CALL, () => takeReadAhead(cell, key)),
      undefined,
    );
    assert.equal(takeReadAhead(cell, key), undefined);
  });

  it("belongs to one cell object: another cell's scope inside neither keeps nor takes, and nothing is kept outside a cell or scope", () => {
    const cell = { row: 4, col: 0 };
    const other = { row: 4, col: 0 };
    keepReadAhead(cell, key, 5, CALL);
    withinArgument(cell, CALL, () => {
      keepReadAhead(cell, key, 3, CALL);
      withinArgument(other, CALL, () => {
        keepReadAhead(cell, key, 4, CALL);
        assert.equal(takeReadAhead(other, key), undefined);
        assert.equal(takeReadAhead(cell, key), undefined);
      });
      keepReadAhead(undefined, key, 6, CALL);
      assert.equal(takeReadAhead(undefined, key), undefined);
      assert.deepEqual(takeReadAhead(cell, key), { value: 3 });
      assert.equal(takeReadAhead(cell, key), undefined);
    });
  });

  it("tells keys apart by name, place and every argument, spaces around one aside", () => {
    const cell = { row: 5, col: 0 };
    withinArgument(cell, CALL, () => {
      keepReadAhead(cell, key, 7, CALL);
      assert.equal(takeReadAhead(cell, readAheadKey("MATCH", ["(A1,A2)", "{1,2}", "1", "IF(RAND()<0.5,1,2)"], 3)), undefined);
      assert.equal(takeReadAhead(cell, readAheadKey("INDEX", ["(A1,A2)", "{1,2}", "1", "IF(RAND()<0.5,1,2)"], 2)), undefined);
      assert.equal(takeReadAhead(cell, readAheadKey("INDEX", ["(A1,A2)", "{1,2}", "1", "IF(RAND()<0.5,2,1)"], 3)), undefined);
      assert.deepEqual(takeReadAhead(cell, readAheadKey("INDEX", ["(A1,A2)", "{1,2}", "1", "IF(RAND()<0.5,1,2)"], 3)), { value: 7 });
    });
  });

  it("is closed even when the reading throws", () => {
    const cell = { row: 6, col: 0 };
    withinArgument(cell, CALL, () => {
      keepReadAhead(cell, key, 8, CALL);
      assert.throws(() =>
        withinArgument(cell, CALL, () => {
          throw new Error("reading failed");
        }),
      );
      assert.deepEqual(takeReadAhead(cell, key), { value: 8 });
    });
  });
});

describe("values handed from a call's argument to the call's own calculation", () => {
  const TRIMMED = `TRIMRANGE(${CALL})`;
  /** Keeps `value` in a scope of CALL inside the reader's scope of `reader`, handing it out as that scope ends. */
  const handedWithin = (cell: { row: number; col: number }, value: number): void => {
    enterReadAheadArgument(cell, CALL);
    try {
      keepReadAhead(cell, key, value, CALL);
    } finally {
      leaveReadAheadArgumentHanding();
    }
  };
  it("are taken by the call's own argument scope, opened in the reader's scope of that call", () => {
    const cell = { row: 7, col: 0 };
    withinArgument(cell, TRIMMED, () => {
      assert.equal(readsArgument(cell, ` trimrange( ${CALL} ) `), true);
      handedWithin(cell, 9);
      enterReadAheadArgumentOf(cell, CALL, "TRIMRANGE", [CALL]);
      try {
        assert.deepEqual(takeReadAhead(cell, key), { value: 9 });
      } finally {
        leaveReadAheadArgument();
      }
      assert.equal(takeReadAhead(cell, key), undefined);
    });
  });
  it("are taken by nothing else: another call, a later scope of the same call, another cell", () => {
    const cell = { row: 8, col: 0 };
    const takenOf = (name: string, args: readonly string[], at: { row: number; col: number }): unknown => {
      enterReadAheadArgumentOf(at, CALL, name, args);
      try {
        return takeReadAhead(at, key);
      } finally {
        leaveReadAheadArgument();
      }
    };
    withinArgument(cell, TRIMMED, () => {
      handedWithin(cell, 10);
      assert.equal(takenOf("TRIMRANGE", [CALL, "1"], cell), undefined);
      assert.equal(takenOf("OFFSET", [CALL], cell), undefined);
      assert.equal(takenOf("TRIMRANGE", [CALL], { row: 8, col: 0 }), undefined);
      assert.deepEqual(takenOf("TRIMRANGE", [CALL], cell), { value: 10 });
      assert.equal(takenOf("TRIMRANGE", [CALL], cell), undefined);
    });
  });
  it("are dropped where no scope of the same cell is around, and gone with the reader's scope", () => {
    const cell = { row: 9, col: 0 };
    handedWithin(cell, 11);
    withinArgument({ row: 9, col: 0 }, TRIMMED, () => handedWithin(cell, 12));
    withinArgument(cell, TRIMMED, () => assert.equal(readsArgument(cell, CALL), false));
    withinArgument(cell, TRIMMED, () => {
      enterReadAheadArgumentOf(cell, CALL, "TRIMRANGE", [CALL]);
      try {
        assert.equal(takeReadAhead(cell, key), undefined);
      } finally {
        leaveReadAheadArgument();
      }
    });
  });
});
