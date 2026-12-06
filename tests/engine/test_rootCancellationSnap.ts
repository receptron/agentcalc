// Excel's cancellation snap at a formula's outermost `+`/`-` (src/engine/rootAddition.ts, rootSnap.ts), and the
// generated check: a `+`/`-` chain over cells, at the root or under a wrapper, answers the root's last
// operation snapped by the independently written rule and anything below it plain. Rerun with SNAP_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cancellationSnapped, mayBeCancelled, snappedAddition } from "../../src/engine/cancellationSnap.ts";
import { rootAdditionLeft } from "../../src/engine/rootAddition.ts";
import { mayBeSnapped, rootSnapped } from "../../src/engine/rootSnap.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { cellAt } from "./cellAccess.ts";
import { generatedCancellingFormula } from "./cancellingFormulas.ts";
import { generatedValueList } from "./cancellingLists.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const RESIDUE = 0.5 - 0.4 - 0.1;
const LEFT = 0.5 - 0.4;
const TINY = 2 ** -60;

const baseSeed = Number(process.env.SNAP_SEED ?? Date.now() % 1_000_000);
const FORMULAS = 1000;
const PAIRS = 2000;
const NUDGES = [0, 2 ** -52, -(2 ** -52), 3 * 2 ** -52, -7 * 2 ** -52, 8 * 2 ** -52, 15 * 2 ** -52, 2 ** -40];

describe("rootAdditionLeft", () => {
  it("is the text before the last + or - at the top level", () => {
    assert.equal(rootAdditionLeft("1E16+1.3-1E16"), "1E16+1.3");
    assert.equal(rootAdditionLeft("0.5-0.4-0.1*1"), "0.5-0.4");
    assert.equal(rootAdditionLeft("(1+7*2^-52)-1"), "(1+7*2^-52)");
    assert.equal(rootAdditionLeft("-(2+5*2^-51)+(2-2^-51)"), "-(2+5*2^-51)");
    assert.equal(rootAdditionLeft("SUM(0.5,-0.4)-0.1"), "SUM(0.5,-0.4)");
    assert.equal(rootAdditionLeft("A1:A2-0.4"), "A1:A2");
    assert.equal(rootAdditionLeft("{0.5,1}-0.4-0.1"), "{0.5,1}-0.4");
    assert.equal(rootAdditionLeft("50%-0.5"), "50%");
    assert.equal(rootAdditionLeft("A1# - 1"), "A1# ");
    assert.equal(rootAdditionLeft("'a-b'!A1+'c+d'!B1"), "'a-b'!A1");
    assert.equal(rootAdditionLeft('LEN("a-b")+1'), 'LEN("a-b")');
    assert.equal(rootAdditionLeft("#N/A+1"), "#N/A");
    assert.equal(rootAdditionLeft("Table1[Col-1]-2"), "Table1[Col-1]");
  });

  it("reads a sign after an operator, a bracket or the start as unary, and an exponent's sign as part of its number", () => {
    assert.equal(rootAdditionLeft("-1"), null);
    assert.equal(rootAdditionLeft("--A1"), null);
    assert.equal(rootAdditionLeft("2^-1"), null);
    assert.equal(rootAdditionLeft("2*-1"), null);
    assert.equal(rootAdditionLeft("1E+16"), null);
    assert.equal(rootAdditionLeft("1E-16*3"), null);
    assert.equal(rootAdditionLeft("1E+16-1E+16"), "1E+16");
  });

  it("is null when the root is anything other than + or -", () => {
    [
      "(1.3+1E16-1E16)",
      "-(1E16+1.3-1E16)",
      "IF(TRUE,1+2-3)",
      "(1-0.9-0.1)*1",
      '0.5-0.4-0.1&""',
      "0.5-0.4-0.1=0",
      "1-2<>0",
      "1+2>=3",
      "A1",
      '"a-b"',
      "{1,-2}",
      "(A1,B1)",
    ].forEach((body) => assert.equal(rootAdditionLeft(body), null, body));
  });

  it("is null for nothing and for unbalanced brackets", () => {
    assert.equal(rootAdditionLeft(""), null);
    assert.equal(rootAdditionLeft("(1+2"), null);
    assert.equal(rootAdditionLeft("1+2)-3"), null);
  });
});

describe("cancellationSnapped and mayBeCancelled", () => {
  it("snaps a result already added as snappedAddition does", () => {
    assert.equal(cancellationSnapped(LEFT, RESIDUE), 0);
    assert.equal(cancellationSnapped(1, 2 ** -49), 2 ** -49);
    assert.equal(cancellationSnapped(0, RESIDUE), RESIDUE);
    assert.equal(cancellationSnapped(Infinity, 1), 1);
    assert.ok(Number.isNaN(cancellationSnapped(1, Number.NaN)));
  });

  it("finds a possible cancellation only in a finite non-zero number of at most four significant bits", () => {
    [RESIDUE, 2, 15, 0.25, -3 * 2 ** -60, 15 * Number.MIN_VALUE, Number.MIN_VALUE, 2 ** 1023].forEach((value) =>
      assert.ok(mayBeCancelled(value), String(value)),
    );
    [0, 17, 31 * 2 ** -60, 0.1, 17 * Number.MIN_VALUE, Infinity, Number.NaN, Number.MAX_VALUE].forEach((value) =>
      assert.ok(!mayBeCancelled(value), String(value)),
    );
  });

  it("finds every result snappedAddition snaps (generated)", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: PAIRS }, () => generatedValueList(random)).forEach((values) => {
      const [left = 0] = values;
      const right = -left * (1 + pick(random, NUDGES));
      if (!Object.is(snappedAddition(left, right), left + right)) assert.ok(mayBeCancelled(left + right), `${left} ${right}`);
    });
  });
});

describe("rootSnapped", () => {
  it("snaps a number against its left operand's value, and leaves anything else", () => {
    assert.equal(rootSnapped(RESIDUE, LEFT), 0);
    assert.equal(rootSnapped(RESIDUE, [[LEFT]]), 0);
    assert.equal(rootSnapped(RESIDUE, [[LEFT, LEFT]]), RESIDUE);
    assert.equal(rootSnapped(RESIDUE, "0.1"), RESIDUE);
    assert.equal(rootSnapped("x", LEFT), "x");
    assert.deepEqual(rootSnapped(spreadsheetError("#NUM!"), LEFT), spreadsheetError("#NUM!"));
  });

  it("meets a table element by element, a single value or a one-cell-wide side stretched", () => {
    assert.deepEqual(rootSnapped([[RESIDUE, 0.5]], [[LEFT, 0.6]]), [[0, 0.5]]);
    assert.deepEqual(rootSnapped([[RESIDUE], [RESIDUE]], LEFT), [[0], [0]]);
    assert.deepEqual(rootSnapped([[RESIDUE, RESIDUE]], [[LEFT], [1]]), [[0, 0]]);
    assert.deepEqual(rootSnapped([[RESIDUE], [RESIDUE]], [[LEFT, 1]]), [[0], [0]]);
    assert.deepEqual(rootSnapped([[RESIDUE], [RESIDUE], [RESIDUE]], [[LEFT], [TINY]]), [[0], [RESIDUE], [RESIDUE]]);
  });

  it("is worth calculating only for an answer holding a possible cancellation", () => {
    assert.ok(mayBeSnapped(RESIDUE));
    assert.ok(mayBeSnapped([["x", RESIDUE]]));
    assert.ok(!mayBeSnapped(0.3));
    assert.ok(!mayBeSnapped([[0, "a", true]]));
  });
});

/** What `formula` answers in B1 beside `column` in column A. */
function answerBeside(column: readonly number[], formula: string): CellValue {
  const data = column.map((value, row) => [{ v: value }, { v: row === 0 ? formula : "" }]);
  return cellAt(new SpreadsheetEngine().calculate({ name: "S", data }).data, 0, 1);
}

describe(`generated formulas (SNAP_SEED=${baseSeed})`, () => {
  it("snap the root's last + or - by the independent rule, and nothing below it", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: FORMULAS }, () => generatedCancellingFormula(random)).forEach(({ column, formula, expected }) => {
      if (expected !== undefined) assert.equal(answerBeside(column, formula), expected, `${formula} ${JSON.stringify(column)}`);
    });
  });
});
