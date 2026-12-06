// Excel's cancellation snap at a formula's outermost `+`/`-` (src/engine/rootAddition.ts, rootSnap.ts), and the
// generated check: a `+`/`-` chain over cells, at the root or under a wrapper, answers the root's last
// operation snapped by the independently written rule and anything below it plain. Rerun with SNAP_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cancellationSnapped, snappedAddition } from "../../src/engine/cancellationSnap.ts";
import { rootAdditionLeft } from "../../src/engine/rootAddition.ts";
import { snappedAtRoot } from "../../src/engine/rootSnap.ts";
import { calculateSheet, functionRegistry, SpreadsheetEngine, type FunctionDefinition } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { cellAt } from "./cellAccess.ts";
import { generatedCancellingFormula } from "./cancellingFormulas.ts";
import { generatedValueList } from "./cancellingLists.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const RESIDUE = 0.5 - 0.4 - 0.1;
const LEFT = 0.5 - 0.4;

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

describe("cancellationSnapped", () => {
  it("snaps a result already added as snappedAddition does", () => {
    assert.equal(cancellationSnapped(LEFT, RESIDUE), 0);
    assert.equal(cancellationSnapped(1, 2 ** -49), 2 ** -49);
    assert.equal(cancellationSnapped(0, RESIDUE), RESIDUE);
    assert.equal(cancellationSnapped(Infinity, 1), 1);
    assert.ok(Number.isNaN(cancellationSnapped(1, Number.NaN)));
  });

  it("is snappedAddition over a result already added (generated)", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: PAIRS }, () => generatedValueList(random)).forEach((values) => {
      const [left = 0] = values;
      const right = -left * (1 + pick(random, NUDGES));
      assert.ok(Object.is(cancellationSnapped(left, left + right), snappedAddition(left, right)), `${left} ${right}`);
    });
  });
});

describe("snappedAtRoot", () => {
  it("snaps the arithmetic's outermost + or - against its left operand", () => {
    assert.equal(snappedAtRoot("0.5-0.4-0.1", RESIDUE), 0);
    assert.equal(snappedAtRoot("(1.0000000000000016)-1", 7 * 2 ** -52), 0);
    assert.equal(snappedAtRoot("(1.0000000000000018)-1", 8 * 2 ** -52), 8 * 2 ** -52);
    assert.equal(snappedAtRoot("1--0.5-1.5", 0), 0);
    assert.equal(snappedAtRoot("__pow(2)(-973)*1.0000000000000009-__pow(2)(-973)", 2 ** -1023), 0);
  });

  it("keeps the answer when the root is not + or -, or the left operand is not arithmetic it reads", () => {
    assert.equal(snappedAtRoot("-2.7755575615628914e-17", RESIDUE), RESIDUE);
    assert.equal(snappedAtRoot("0.5-0.4-0.1+0", RESIDUE), RESIDUE);
    assert.equal(snappedAtRoot("(0.1)*1", RESIDUE), RESIDUE);
    assert.equal(snappedAtRoot("x-1", RESIDUE), RESIDUE);
    assert.equal(snappedAtRoot("", RESIDUE), RESIDUE);
  });
});

describe("a cell formula snapped at its root", () => {
  it("calls each function once", () => {
    const counter = { calls: 0 };
    const probe: FunctionDefinition = {
      name: "PROBE",
      minArgs: 0,
      maxArgs: 0,
      handler: () => {
        counter.calls += 1;
        return 0.5;
      },
    };
    const sheet = { name: "S", data: [[{ v: "=PROBE()-0.4-0.1" }]] };
    const result = functionRegistry.withOverlay(new Map([["PROBE", probe]]), () => calculateSheet(sheet));
    assert.equal(counter.calls, 1);
    assert.deepEqual(result.data, [[0]]);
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
