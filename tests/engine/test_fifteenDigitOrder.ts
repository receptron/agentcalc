// The comparison operators order two numbers at 15 significant digits (src/engine/fifteenDigitOrder.ts):
// the rule itself, Excel's recorded answers, and the generated check that every operator in a formula
// agrees with an independently written 15-digit order (tests/engine/fifteenDigitPairs.ts) while
// criteria, lookups and sorting stay exact. Rerun with ORDER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { compareAtFifteenDigits } from "../../src/engine/fifteenDigitOrder.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { cellAt } from "./cellAccess.ts";
import { generatedPair, independentFifteenDigitOrder } from "./fifteenDigitPairs.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { seededRandom } from "./seededRandom.ts";

const signOf = (ordering: number): number => Math.sign(ordering) || 0;

describe("compareAtFifteenDigits", () => {
  it("finds numbers equal to 15 significant digits equal", () => {
    assert.equal(compareAtFifteenDigits(71 * 0.1, 71 / 10), 0);
    assert.equal(compareAtFifteenDigits(1, 1 + 2 ** -48), 0);
    assert.equal(compareAtFifteenDigits(1e300, 1e300 * (1 + 2 ** -48)), 0);
    assert.equal(compareAtFifteenDigits(0.1 + 0.2, 0.3), 0);
  });

  it("orders numbers that differ within 15 digits", () => {
    assert.equal(signOf(compareAtFifteenDigits(1, 1 + 2 ** -47)), -1);
    assert.equal(signOf(compareAtFifteenDigits(1 + 4 / 2 ** 50, 1 + 7 / 2 ** 50)), -1);
    assert.equal(signOf(compareAtFifteenDigits(-1, -(1 + 2 ** -47))), 1);
  });

  it("rounds an exact tie away from 0", () => {
    assert.equal(compareAtFifteenDigits(1e15 + 5, 1e15 + 10), 0);
    assert.equal(signOf(compareAtFifteenDigits(1e15 + 5, 1e15)), 1);
    assert.equal(compareAtFifteenDigits(1e15 + 4, 1e15), 0);
    assert.equal(compareAtFifteenDigits(-(1e15 + 5), -(1e15 + 10)), 0);
  });

  it("rounds each value relative to itself, so nothing is equal to 0 but 0", () => {
    assert.equal(signOf(compareAtFifteenDigits(0, 1e-300)), -1);
    assert.equal(signOf(compareAtFifteenDigits(-1e-300, 1e-300)), -1);
    assert.equal(signOf(compareAtFifteenDigits(0, Number.MIN_VALUE)), -1);
    assert.equal(signOf(compareAtFifteenDigits(-0, 0)), 0);
    assert.equal(signOf(compareAtFifteenDigits(Number.MIN_VALUE, 2 * Number.MIN_VALUE)), -1);
  });

  it("does not overflow at the largest double", () => {
    assert.equal(compareAtFifteenDigits(Number.MAX_VALUE, 1.7976931348623155e308), 0);
    assert.equal(signOf(compareAtFifteenDigits(Number.MAX_VALUE, Number.POSITIVE_INFINITY)), -1);
  });
});

describe("comparison at 15 digits, against Excel's recorded answers", () => {
  recordedCases("comparison-fifteen-digits-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

const OPERATORS = ["=", "<>", "<", "<=", ">", ">="] as const;
const OUTCOME: Readonly<Record<(typeof OPERATORS)[number], (ordering: number) => boolean>> = {
  "=": (ordering) => ordering === 0,
  "<>": (ordering) => ordering !== 0,
  "<": (ordering) => ordering < 0,
  "<=": (ordering) => ordering <= 0,
  ">": (ordering) => ordering > 0,
  ">=": (ordering) => ordering >= 0,
};

const EXACT_COLUMNS = (row: number): string[] => [`=MATCH(B${row},A${row},0)`, `=MAX(A${row},B${row})`, `=INDEX(SORT(A${row}:B${row},1,1,TRUE),1,1)`];
const PAIRS_PER_RUN = 400;

function calculatedRows(pairs: readonly [number, number][]): CellValue[][] {
  const data = pairs.map(([left, right], index) => {
    const row = index + 1;
    const operators = OPERATORS.map((operator) => ({ v: `=A${row}${operator}B${row}` }));
    const bracketed = { v: `=IF((A${row}=B${row}),1,0)` };
    return [{ v: left }, { v: right }, ...operators, bracketed, ...EXACT_COLUMNS(row).map((v) => ({ v }))];
  });
  return new SpreadsheetEngine().calculate({ name: "S", data }).data;
}

const baseSeed = Number(process.env["ORDER_SEED"] ?? Date.now() % 1_000_000);

describe(`generated number pairs (ORDER_SEED=${baseSeed})`, () => {
  const random = seededRandom(baseSeed);
  const pairs = Array.from({ length: PAIRS_PER_RUN }, () => generatedPair(random));
  const grid = calculatedRows(pairs);

  it("answers every operator by the 15-digit order, in a cell and inside brackets", () => {
    pairs.forEach(([left, right], index) => {
      const ordering = independentFifteenDigitOrder(left, right);
      OPERATORS.forEach((operator, k) => assert.equal(cellAt(grid, index, 2 + k), OUTCOME[operator](ordering), `${left} ${operator} ${right}`));
      assert.equal(cellAt(grid, index, 2 + OPERATORS.length), ordering === 0 ? 1 : 0, `IF((${left}=${right}))`);
    });
  });

  it("keeps MATCH, MAX and SORT exact", () => {
    const first = 3 + OPERATORS.length;
    pairs.forEach(([left, right], index) => {
      const label = `${left} ${right}`;
      assert.equal(cellAt(grid, index, first), left === right ? 1 : "#N/A", `MATCH ${label}`);
      assert.equal(cellAt(grid, index, first + 1), Math.max(left, right), `MAX ${label}`);
      assert.equal(cellAt(grid, index, first + 2), Math.min(left, right), `SORT ${label}`);
    });
  });
});
