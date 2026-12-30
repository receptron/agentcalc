import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  carryReadAheadThroughRewrite,
  enterReadAheadArgument,
  enterReadAheadArgumentOf,
  keepReadAhead,
  keepSingleReadAhead,
  leaveReadAheadArgument,
  leaveReadAheadArgumentHanding,
  peekSingleReadAhead,
  readAheadKey,
  readsArgument,
  takeReadAhead,
  takeSingleReadAhead,
} from "../../src/engine/readAheadValues.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { rekeyedCall } from "../../src/engine/rewrittenCallKeys.ts";
import { caughtKeyName } from "../../src/engine/caughtArgument.ts";
import { choiceKey } from "../../src/engine/choiceKey.ts";
import type { FormulaValue } from "../../src/engine/types.ts";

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

interface Cell {
  row: number;
  col: number;
}
const TRIMMED = `TRIMRANGE(${CALL})`;
/** Keeps `value` in a scope of CALL, handing it to the scope around as that scope ends. */
const handedWithin = (cell: Cell, value: number): void => {
  enterReadAheadArgument(cell, CALL);
  try {
    keepReadAhead(cell, key, value, CALL);
  } finally {
    leaveReadAheadArgumentHanding(TRIMMED);
  }
};
/** What a scope of CALL opened for `call` takes under `key`, or nothing taken when `take` is false. */
const takenOf = (cell: Cell, call: string, take = true): unknown => {
  enterReadAheadArgumentOf(cell, CALL, call);
  try {
    return take ? takeReadAhead(cell, key) : undefined;
  } finally {
    leaveReadAheadArgument();
  }
};
describe("values handed from a call's argument to the call's own calculation", () => {
  it("tell whether the innermost scope, the same cell's, reads a call", () => {
    const cell = { row: 7, col: 0 };
    withinArgument(cell, TRIMMED, () => {
      assert.equal(readsArgument(cell, ` trimrange( ${CALL} ) `), true);
      assert.equal(readsArgument(cell, CALL), false);
      assert.equal(readsArgument({ row: 7, col: 0 }, TRIMMED), false);
    });
    assert.equal(readsArgument(cell, TRIMMED), false);
  });
  it("are taken once by the scope opened for the call they were handed for", () => {
    const cell = { row: 8, col: 0 };
    withinArgument(cell, TRIMMED, () => {
      handedWithin(cell, 9);
      assert.deepEqual(takenOf(cell, ` trimrange( ${CALL} ) `), { value: 9 });
      assert.equal(takenOf(cell, TRIMMED), undefined);
      assert.equal(takeReadAhead(cell, key), undefined);
    });
  });
  it("are moved, not copied: a scope that took them and read nothing leaves nothing for the next", () => {
    const cell = { row: 9, col: 0 };
    withinArgument(cell, TRIMMED, () => {
      handedWithin(cell, 10);
      takenOf(cell, TRIMMED, false);
      assert.equal(takenOf(cell, TRIMMED), undefined);
    });
  });
  it("are taken by no scope opened for another call or in another cell", () => {
    const cell = { row: 10, col: 0 };
    withinArgument(cell, TRIMMED, () => {
      handedWithin(cell, 11);
      assert.equal(takenOf(cell, `OFFSET(${CALL})`), undefined);
      assert.equal(takenOf(cell, `TRIMRANGE(${CALL},1)`), undefined);
      assert.equal(takenOf({ row: 10, col: 0 }, TRIMMED), undefined);
      assert.deepEqual(takenOf(cell, TRIMMED), { value: 11 });
    });
  });
  it("are dropped where the scope around is another cell's, or there is none", () => {
    const cell = { row: 11, col: 0 };
    const other = { row: 11, col: 0 };
    handedWithin(cell, 12);
    withinArgument(other, TRIMMED, () => {
      handedWithin(cell, 13);
      assert.equal(takenOf(other, TRIMMED), undefined);
      assert.equal(takeReadAhead(other, key), undefined);
    });
    withinArgument(cell, TRIMMED, () => assert.equal(takenOf(cell, TRIMMED), undefined));
  });
});

describe("values kept for a call carried over to the same call rewritten with the reference an operand answers", () => {
  const ARGS = "(A1,A2),{1,2}+0*INDEX(A1,1),1,IF(RAND()<0.5,1,2)";
  const FROM = `INDEX(${ARGS})`;
  const TO = "INDEX((A1,A2),{1,2}+0*A1,1,IF(RAND()<0.5,1,2))";
  const fromKey = readAheadKey("INDEX", ["(A1,A2)", "{1,2}+0*INDEX(A1,1)", "1", "IF(RAND()<0.5,1,2)"], 3);
  const toKey = readAheadKey("INDEX", ["(A1,A2)", "{1,2}+0*A1", "1", "IF(RAND()<0.5,1,2)"], 3);
  /** What the scope of FROM takes under the rewritten key after a carry, and which call it then reads. */
  const carried = (cell: Cell, scopeCell: Cell, from: string): { taken: unknown; reads: string } =>
    withinArgument(scopeCell, FROM, () => {
      keepReadAhead(scopeCell, fromKey, 7, FROM);
      carryReadAheadThroughRewrite(cell, from, TO, rekeyedCall("INDEX", ARGS, TO));
      const reads = readsArgument(scopeCell, TO) ? "to" : readsArgument(scopeCell, FROM) ? "from" : "neither";
      return { taken: takeReadAhead(scopeCell, toKey), reads };
    });
  it("are taken under the rewritten call's key by the scope reading the call, which then reads the rewritten call", () => {
    const cell = { row: 12, col: 0 };
    assert.deepEqual(carried(cell, cell, FROM), { taken: { value: 7 }, reads: "to" });
    assert.deepEqual(carried(cell, cell, ` index( ${ARGS} ) `), { taken: { value: 7 }, reads: "to" });
  });
  it("are left as they were, the scope still reading the call, for another call, another cell, or no scope", () => {
    const cell = { row: 13, col: 0 };
    assert.deepEqual(carried(cell, cell, `INDEX(${ARGS},1)`), { taken: undefined, reads: "from" });
    assert.deepEqual(carried({ row: 13, col: 0 }, cell, FROM), { taken: undefined, reads: "from" });
    assert.doesNotThrow(() => carryReadAheadThroughRewrite(cell, FROM, TO, (k) => k));
  });
});

describe("a kept key renamed for its call rewritten", () => {
  const rekey = rekeyedCall("SUM", "A1, INDEX(B1,1)", "SUM(A1,B1)");
  it("renames each argument's key to the rewritten call's, and leaves any other key", () => {
    assert.equal(rekey(readAheadKey("SUM", ["A1", "INDEX(B1,1)"], 1)), readAheadKey("SUM", ["A1", "B1"], 1));
    assert.equal(rekey(readAheadKey("SUM", ["A1", "INDEX(B1,1)"], 0)), readAheadKey("SUM", ["A1", "B1"], 0));
    assert.equal(rekey("other"), "other");
    const atPlace = (place: string): string => readAheadKey("SUM", ["A1", "INDEX(B1,1)"], 0).replace("\u00000\u0000", `\u0000${place}\u0000`);
    ["01", "-1", "-0", "1.0", "1e0", " 1", "2", "", "0x1", "Infinity"].forEach((place) => assert.equal(rekey(atPlace(place)), atPlace(place), place));
    assert.equal(rekey(readAheadKey("SUM", ["A1", "INDEX(B1,1)"], 2)), readAheadKey("SUM", ["A1", "INDEX(B1,1)"], 2));
    assert.equal(rekeyedCall("sum", "A1,INDEX(B1,1)", " sum( A1 , B1 ) ")(readAheadKey("SUM", ["A1", "INDEX(B1,1)"], 1)), readAheadKey("SUM", ["A1", "B1"], 1));
  });
  it("leaves every key when the rewrite is not the same call with as many arguments", () => {
    const key0 = readAheadKey("SUM", ["A1", "INDEX(B1,1)"], 1);
    ["MAX(A1,B1)", "SUM(A1)", "SUM(A1,B1)+1", "SUM(A1,B1)*SUM(C1)", "SUM(A1)+SUM(B1)", "", "A1"].forEach((rewritten) =>
      assert.equal(rekeyedCall("SUM", "A1, INDEX(B1,1)", rewritten)(key0), key0, rewritten),
    );
  });
});

describe("a decision's kept operand renamed for its choice rewritten", () => {
  const [before, after] = ["IFERROR(SORT(RAND()),INDEX(A1,1))", "IFERROR(SORT(RAND()),A1)"];
  const MANY = [[[0.1], [0.2]]];
  const call = rekeyedCall("IFERROR", "SORT(RAND()),INDEX(A1,1)", after);
  const rekey = (key: string): string => call(key, MANY);
  it("follows a table of more than one cell standing alone in an argument the rewrite left as written", () => {
    assert.equal(rekey(choiceKey(before, 8, "SORT(RAND())")), choiceKey(after, 8, "SORT(RAND())"));
    assert.equal(
      rekeyedCall("IFERROR", "SORT(RAND()),INDEX(A1,1)", ` ${after} `)(choiceKey(before, 8, "SORT(RAND())"), MANY),
      choiceKey(after, 8, "SORT(RAND())"),
    );
  });
  it("leaves a one-cell table, a value, or nothing kept, which the choice's own reading may read again", () => {
    const operand = choiceKey(before, 8, "SORT(RAND())");
    const kept: readonly (readonly FormulaValue[])[] = [[], [[[0.1]]], [0.1], [[[0.1], [0.2]], [[0.3]]], [[[0.1], [0.2]], 0.3], [[]], [[[]]]];
    kept.forEach((values) => assert.equal(call(operand, values), operand, JSON.stringify(values)));
    assert.equal(call(operand), operand);
  });
  it("leaves a table its choice reads anything before, as a rewritten argument before it is", () => {
    const moved = rekeyedCall("IF", "INDEX(A1:A3,1),SORT(RAND()),2", "IF(A1,SORT(RAND()),2)");
    const key = choiceKey("IF(INDEX(A1:A3,1),SORT(RAND()),2)", 18, "SORT(RAND())");
    assert.equal(moved(key, MANY), key);
  });
  it("leaves the key of a rewritten argument, a part of an argument, another choice, another place, or a rewrite that is not the same call", () => {
    const kept = [
      choiceKey(before, 21, "INDEX(A1,1)"),
      choiceKey("IFERROR(SORT(RAND()),INDEX(A1,2))", 8, "SORT(RAND())"),
      choiceKey("IFNA(SORT(RAND()),INDEX(A1,1))", 5, "SORT(RAND())"),
      choiceKey(before, 9, "SORT(RAND())"),
      choiceKey(before, 8, "RAND()"),
      choiceKey(before, 13, "RAND()"),
    ];
    kept.forEach((key) => assert.equal(rekey(key), key, JSON.stringify(key)));
    const operand = choiceKey(before, 8, "SORT(RAND())");
    ["IFNA(SORT(RAND()),A1)", "IFERROR(SORT(RAND()))", "IFERROR(SORT(RAND()),A1)+1", ""].forEach((rewritten) =>
      assert.equal(rekeyedCall("IFERROR", "SORT(RAND()),INDEX(A1,1)", rewritten)(operand, MANY), operand, rewritten),
    );
  });
});

describe("a catcher's kept first argument carried over to the catcher rewritten with the reference its fallback answers", () => {
  const ARGS = "INDEX(A1:A4,IF(RAND()<0.5,1,2)),INDEX(A1:A4,1)";
  const FROM = `IFERROR(${ARGS})`;
  const TO = "IFERROR(INDEX(A1:A4,IF(RAND()<0.5,1,2)),A1)";
  const caughtKey = (args: string[]): string => readAheadKey(caughtKeyName("IFERROR"), args, 0);
  const [fromKey, toKey] = [caughtKey(["INDEX(A1:A4,IF(RAND()<0.5,1,2))", "INDEX(A1:A4,1)"]), caughtKey(["INDEX(A1:A4,IF(RAND()<0.5,1,2))", "A1"])];

  it("is taken under the rewritten catcher's key", () => {
    const cell = { row: 14, col: 0 };
    withinArgument(cell, FROM, () => {
      keepSingleReadAhead(cell, fromKey, 7, FROM);
      carryReadAheadThroughRewrite(cell, FROM, TO, rekeyedCall("IFERROR", ARGS, TO));
      assert.equal(peekSingleReadAhead(cell, fromKey), undefined);
      assert.deepEqual(takeSingleReadAhead(cell, toKey), { value: 7 });
    });
  });

  it("renames only the catcher's own key, at its first place, for the same catcher", () => {
    const rekey = rekeyedCall("IFERROR", ARGS, TO);
    assert.equal(rekey(fromKey), toKey);
    ["1", "9"].forEach((place) => {
      const atPlace = fromKey.replace("\u00000\u0000", `\u0000${place}\u0000`);
      assert.equal(rekey(atPlace), atPlace, place);
    });
    const ownAtOne = readAheadKey("IFERROR", ["INDEX(A1:A4,IF(RAND()<0.5,1,2))", "INDEX(A1:A4,1)"], 1);
    assert.equal(rekey(ownAtOne), readAheadKey("IFERROR", ["INDEX(A1:A4,IF(RAND()<0.5,1,2))", "A1"], 1));
    assert.equal(rekeyedCall("IFNA", ARGS, TO)(fromKey), fromKey);
    const otherCaught = readAheadKey(caughtKeyName("IFNA"), ["INDEX(A1:A4,IF(RAND()<0.5,1,2))", "INDEX(A1:A4,1)"], 0);
    assert.equal(rekey(otherCaught), otherCaught);
  });
});
