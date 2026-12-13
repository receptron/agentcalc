// LINEST, LOGEST, TREND over several x and GROWTH: against exact references
// (tests/tools/generate_linest_reference.py, which also reproduces Microsoft's worked examples),
// against the argument rules, and against properties that hold for any data. Generated cases print
// their seed; rerun one with LINEST_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SpreadsheetEngine, type CellValue } from "../../src/engine/index.ts";
import { indexToColumn } from "../../src/engine/parser.ts";
import { pick, seededRandom } from "./seededRandom.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";

const RELATIVE_TOLERANCE = 1e-9;

interface ReferenceCase {
  fn: string;
  y: number[][];
  x: number[][] | null;
  newX?: number[][];
  const: boolean;
  stats?: boolean;
  expected: (number | string)[][];
}

const isReferenceCase = (value: unknown): value is ReferenceCase => typeof value === "object" && value !== null && "fn" in value && "expected" in value;
const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/linest-reference.json", import.meta.url), "utf8"));
const REFERENCE: ReferenceCase[] = Array.isArray(parsed) ? parsed.filter(isReferenceCase) : [];

/** Grids laid side by side from A1, a column apart, with `formula` written below them all. Answers
 *  each grid's range and what the formula spills. */
function spilledBeside(grids: StoredCellValue[][][], formulaOf: (ranges: string[]) => string): CellValue[][] {
  const height = Math.max(1, ...grids.map((grid) => grid.length));
  const rows: StoredCellValue[][] = Array.from({ length: height + 1 }, () => []);
  const ranges = grids.map((grid, index) => {
    const left = grids.slice(0, index).reduce((col, earlier) => col + (earlier[0]?.length ?? 0) + 1, 0);
    grid.forEach((cells, r) =>
      cells.forEach((value, c) => {
        const target = rows[r];
        if (target) target[left + c] = value;
      }),
    );
    return `${indexToColumn(left)}1:${indexToColumn(left + (grid[0]?.length ?? 1) - 1)}${grid.length}`;
  });
  rows.push([formulaOf(ranges)]);
  const filled = rows.map((row) => Array.from({ length: Math.max(row.length, 1) }, (_, c) => ({ v: row[c] ?? "" })));
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: filled }]);
  return (sheet?.data.slice(height + 1) ?? []).filter((row) => row.some((cell) => cell !== ""));
}

const flag = (value: boolean): string => (value ? "TRUE" : "FALSE");

function formulaFor(reference: ReferenceCase): { grids: StoredCellValue[][][]; formulaOf: (ranges: string[]) => string } {
  const grids: StoredCellValue[][][] = [reference.y, ...(reference.x ? [reference.x] : []), ...(reference.newX ? [reference.newX] : [])];
  const formulaOf = (ranges: string[]): string => {
    const [y, ...rest] = ranges;
    const x = reference.x ? rest.shift() : "";
    if (reference.newX) return `=${reference.fn}(${y},${x},${rest[0]},${flag(reference.const)})`;
    return `=${reference.fn}(${y},${x},${flag(reference.const)},${flag(reference.stats ?? false)})`;
  };
  return { grids, formulaOf };
}

const assertTableClose = (actual: CellValue[][], expected: (number | string)[][], label: string): void => {
  assert.equal(actual.length, expected.length, `${label}: rows ${JSON.stringify(actual)}`);
  expected.forEach((row, r) =>
    row.forEach((value, c) => {
      const got = actual[r]?.[c];
      if (typeof value === "string") {
        assert.equal(got, value, `${label} [${r}][${c}]`);
        return;
      }
      const error = Math.abs(Number(got) - value) / Math.max(Math.abs(value), 1);
      assert.ok(typeof got === "number" && error <= RELATIVE_TOLERANCE, `${label} [${r}][${c}]: ${String(got)} vs ${value}`);
    }),
  );
};

describe("against the exact references", () => {
  REFERENCE.forEach((reference, index) => {
    it(`${reference.fn} case ${index}`, () => {
      const { grids, formulaOf } = formulaFor(reference);
      assertTableClose(spilledBeside(grids, formulaOf), reference.expected, `${reference.fn} ${JSON.stringify(reference)}`);
    });
  });
});

const column = (values: StoredCellValue[]): StoredCellValue[][] => values.map((value) => [value]);

describe("on x far from 0 against its spread", () => {
  // Exact least squares over the cells' doubles: python3 with fractions.Fraction(float(v)) for each
  // cell, slope = Sxy/Sxx, intercept = ȳ - slope·x̄, r² = Sxy²/(Sxx·Syy), each rounded once.
  it("LINEST's slope, constant and r² for x 1000.0001 … 1000.0005 are the exact values", () => {
    const x = column([1000.0001, 1000.0002, 1000.0003, 1000.0004, 1000.0005]);
    const y = column([2001, 2003, 2002, 2005, 2004]);
    const table = spilledBeside([y, x], ([ys, xs]) => `=LINEST(${ys},${xs},TRUE,TRUE)`);
    assertTableClose([table[0] ?? [], [table[2]?.[0] ?? ""]], [[7999.999998824933, -7997999.398824932], [0.6399999999272404]], "x 1000.0001 … 1000.0005");
  });

  it("keeps x 1E12 + 1 … 5, which only its spread tells apart from the constant", () => {
    // python3: Fraction least squares over the cells; slope 4/5, intercept 10011/5 - (4/5)(1E12 + 3).
    const x = column(["=1E12+1", "=1E12+2", "=1E12+3", "=1E12+4", "=1E12+5"]);
    const y = column([2001, 2003, 2002, 2005, 2004]);
    const [coefficients = []] = spilledBeside([y, x], ([ys, xs]) => `=LINEST(${ys},${xs})`);
    assertTableClose([coefficients], [[0.8, -799999997999.4]], "x 1E12 + 1 … 5");
  });

  it("fits x near 1E15, whose sum passes 2^52, to every digit", () => {
    // python3: Fraction least squares over the cells; slope -1030/727, intercept 1029999999999987544/727.
    const x = column([999999999999990, 999999999999990, 1000000000000007, 1000000000000006, 1000000000000003]);
    const y = column([-27, 21, -33, -18, -23]);
    const [coefficients = []] = spilledBeside([y, x], ([ys, xs]) => `=LINEST(${ys},${xs})`);
    assert.deepEqual(coefficients, [-1030 / 727, 1029999999999987600 / 727]);
  });
});

describe("against Excel's recorded answer for collinear columns", () => {
  it("leaves out two columns of one value each (formulon's oracle, linest_singular_collinear_num)", () => {
    const [coefficients = []] = spilledBeside([], () => "=LINEST({1;2;3;4},{1,2;1,2;1,2;1,2})");
    assert.deepEqual(coefficients, [0, 0, 2.5]);
  });
});

describe("with array expressions", () => {
  it("Microsoft's Example 2: the line's value in month 9 as SUM(LINEST(…)*{9,1})", () => {
    const sales = column([3100, 4500, 4400, 5400, 7500, 8100]);
    const months = column([1, 2, 3, 4, 5, 6]);
    assertTableClose(
      spilledBeside([months, sales], ([x, y]) => `=SUM(LINEST(${y},${x})*{9,1})`),
      [[11000]],
      "Microsoft's published answer",
    );
  });

  it("fits a polynomial when x is raised to an array of powers", () => {
    const xs = [1, 2, 3, 4, 5, 6, 7];
    const ys = column(xs.map((x) => 2 + 3 * x - 0.5 * x * x + 0.1 * x ** 3));
    assertTableClose(
      spilledBeside([ys, column(xs)], ([y, x]) => `=LINEST(${y},${x}^{1,2,3})`),
      [[0.1, -0.5, 3, 2]],
      "y = 0.1x³ − 0.5x² + 3x + 2",
    );
    assertTableClose(
      spilledBeside([ys, column(xs)], ([y, x]) => `=TREND(${y},${x}^{1,2,3},8^{1,2,3})`),
      [[2 + 24 - 32 + 51.2]],
      "the cubic at 8",
    );
  });
});

const ys = column([3, 5, 9, 11]);
const xs = column([1, 2, 4, 5]);

describe("the argument rules", () => {
  it("LINEST without stats is one row, and with const FALSE has a constant of 0", () => {
    assertTableClose(
      spilledBeside([ys, xs], ([y, x]) => `=LINEST(${y},${x})`),
      [[2, 1]],
      "y = 2x + 1",
    );
    assert.deepEqual(spilledBeside([ys, xs], ([y, x]) => `=LINEST(${y},${x},FALSE)`)[0]?.[1], 0);
  });

  it("answers #REF! for x of another shape, then #VALUE! for a blank, text or an error cell", () => {
    assert.deepEqual(
      spilledBeside([ys, column([1, 2, 3])], ([y, x]) => `=LINEST(${y},${x})`),
      [["#REF!"]],
    );
    assert.deepEqual(
      spilledBeside([ys, column([1, "", 3, 4])], ([y, x]) => `=LINEST(${y},${x})`),
      [["#VALUE!"]],
    );
    assert.deepEqual(
      spilledBeside([ys, column([1, "x", 3, 4])], ([y, x]) => `=LINEST(${y},${x})`),
      [["#VALUE!"]],
    );
    assert.deepEqual(
      spilledBeside([ys, column([1, "=1/0", 3, 4])], ([y, x]) => `=LINEST(${y},${x})`),
      [["#VALUE!"]],
    );
  });

  it("LOGEST and GROWTH need every y above 0", () => {
    assert.deepEqual(
      spilledBeside([column([3, 0, 9, 11]), xs], ([y, x]) => `=LOGEST(${y},${x})`),
      [["#NUM!"]],
    );
    assert.deepEqual(
      spilledBeside([column([3, -1, 9, 11]), xs], ([y, x]) => `=GROWTH(${y},${x},5)`),
      [["#NUM!"]],
    );
  });
});

describe("the argument rules", () => {
  it("TREND and GROWTH answer at known_x when new_x is left out, and one value per new x of one variable", () => {
    assertTableClose(
      spilledBeside([ys, xs], ([y, x]) => `=TREND(${y},${x})`),
      [[3], [5], [9], [11]],
      "the line at each known x",
    );
    assertTableClose(
      spilledBeside([ys, xs, [[6, 7]]], ([y, x, newX]) => `=TREND(${y},${x},${newX})`),
      [[13, 15]],
      "a row of new x",
    );
    assertTableClose(
      spilledBeside([column([2, 4, 8, 16])], ([y]) => `=GROWTH(${y},,5)`),
      [[32]],
      "doubling",
    );
  });

  it("TREND left without x and new_x fits 1, 2, 3, … laid out as known_y is", () => {
    assertTableClose(
      spilledBeside(
        [
          [
            [2, 4],
            [6, 8],
          ],
        ],
        ([y]) => `=TREND(${y})`,
      ),
      [
        [2, 4],
        [6, 8],
      ],
      "y = 2x at x = 1, 2, 3, 4",
    );
  });

  it("TREND reads an error cell in new_x as #VALUE!, and reads one new x as it always has", () => {
    assert.deepEqual(
      spilledBeside([ys, xs, column([6, "=1/0"])], ([y, x, newX]) => `=TREND(${y},${x},${newX})`),
      [["#VALUE!"]],
    );
    // At one new x, the new x is read first: its #VALUE! comes before known_x's #REF!.
    assert.deepEqual(
      spilledBeside([ys, column([1, 2, 3])], ([y, x]) => `=TREND(${y},${x},"x")`),
      [["#VALUE!"]],
    );
  });
});

describe("the argument rules", () => {
  it("TREND over variables in rows wants one row of new_x per variable", () => {
    const rowY = [[3, 5, 9, 11, 16]];
    const rowXs = [
      [1, 2, 4, 5, 7],
      [0, 1, 1, 3, 2],
    ];
    assert.deepEqual(
      spilledBeside([rowY, rowXs, [[1], [2], [3]]], ([y, x, newX]) => `=TREND(${y},${x},${newX})`),
      [["#REF!"]],
    );
  });

  it("TREND over several variables wants one value per variable in each row of new_x", () => {
    const twoXs = [
      [1, 0],
      [2, 1],
      [4, 1],
      [5, 3],
    ];
    assert.deepEqual(
      spilledBeside([ys, twoXs, [[1, 2, 3]]], ([y, x, newX]) => `=TREND(${y},${x},${newX})`),
      [["#REF!"]],
    );
  });
});

/** The least-squares line through whole numbers, from exact integer arithmetic, rounded once at the
 *  end; null when every x is the same. */
function exactLine(xs: readonly number[], ys: readonly number[]): { slope: number; intercept: number } | null {
  const count = BigInt(xs.length);
  const [sumX, sumY] = [xs, ys].map((values) => values.reduce((sum, value) => sum + BigInt(value), 0n));
  const centred = (values: readonly number[], total: bigint): bigint[] => values.map((value) => BigInt(value) * count - total);
  const [dx, dy] = [centred(xs, sumX ?? 0n), centred(ys, sumY ?? 0n)];
  const across = dx.reduce((sum, value, index) => sum + value * (dy[index] ?? 0n), 0n);
  const spread = dx.reduce((sum, value) => sum + value * value, 0n);
  if (spread === 0n) return null;
  const interceptNumerator = (sumY ?? 0n) * spread - across * (sumX ?? 0n);
  return { slope: Number(across) / Number(spread), intercept: Number(interceptNumerator) / Number(count * spread) };
}

const baseSeed = Number(process.env["LINEST_SEED"] ?? Date.now() % 1_000_000);

describe(`properties over generated data (seed ${baseSeed})`, () => {
  it("TREND at the known x of several variables is LINEST's coefficients applied to them, and the residuals sum to 0 with a constant", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 12 }).forEach(() => {
      const variables = 2 + Math.floor(random() * 2);
      const count = variables + 2 + Math.floor(random() * 5);
      const x = Array.from({ length: count }, () => Array.from({ length: variables }, () => Math.round(random() * 200 - 100) / 10));
      const y = column(Array.from({ length: count }, () => Math.round(random() * 400 - 200) / 10));
      const label = `seed ${baseSeed}: ${JSON.stringify([y, x])}`;
      const [coefficients = []] = spilledBeside([y, x], ([ys, xs]) => `=LINEST(${ys},${xs})`);
      const fitted = spilledBeside([y, x], ([ys, xs]) => `=TREND(${ys},${xs})`).map((row) => Number(row[0]));
      const intercept = Number(coefficients[variables]);
      const byHand = x.map((row) => row.reduce((sum, value, index) => sum + value * Number(coefficients[variables - 1 - index]), intercept));
      fitted.forEach((value, index) => assert.ok(Math.abs(value - (byHand[index] ?? 0)) <= 1e-9 * Math.max(1, Math.abs(value)), label));
      const residualSum = y.reduce((sum, [value], index) => sum + Number(value) - (fitted[index] ?? 0), 0);
      assert.ok(Math.abs(residualSum) <= 1e-8, `${label}: residuals sum to ${residualSum}`);
    });
  });

  it("TREND at a column of new x answers, cell for cell, exactly what TREND at each x alone answers", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: 12 }).forEach(() => {
      const count = 2 + Math.floor(random() * 6);
      const y = column(Array.from({ length: count }, () => Math.round(random() * 400 - 200) / 10));
      const x = column(Array.from({ length: count }, () => Math.round(random() * 200 - 100) / 10));
      const newX = column(Array.from({ length: 3 }, () => Math.round(random() * 300 - 150) / 10));
      const constant = random() < 0.5 ? "TRUE" : "FALSE";
      const table = spilledBeside([y, x, newX], ([ys, xs, news]) => `=TREND(${ys},${xs},${news},${constant})`).map((row) => row[0]);
      const one = newX.map((_, index) => spilledBeside([y, x, newX], ([ys, xs]) => `=TREND(${ys},${xs},${indexToColumn(4)}${index + 1},${constant})`)[0]?.[0]);
      assert.deepEqual(table, one, `seed ${baseSeed}: ${JSON.stringify([y, x, newX, constant])}`);
    });
  });
});

describe(`properties over generated data (seed ${baseSeed})`, () => {
  it("LINEST over one x far from 0 answers SLOPE's, INTERCEPT's and RSQ's values for the same data", () => {
    const random = seededRandom(baseSeed + 3);
    Array.from({ length: 24 }).forEach(() => {
      const count = 3 + Math.floor(random() * 10);
      const spread = 10 ** Math.floor(random() * 7 - 4);
      const xCenter = pick(random, [0, 1, 1e3, 1e6]) * spread * pick(random, [1, -1]);
      const yCenter = pick(random, [0, 10, 2000, 1e6]);
      const x = column(Array.from({ length: count }, () => xCenter + spread * (random() - 0.5)));
      const y = column(Array.from({ length: count }, () => yCenter + random() * 10));
      const label = `seed ${baseSeed}: ${JSON.stringify([y, x])}`;
      const table = spilledBeside([y, x], ([ys, xs]) => `=LINEST(${ys},${xs},TRUE,TRUE)`);
      const [slope, intercept, rSquared] = [table[0]?.[0], table[0]?.[1], table[2]?.[0]];
      const [[bySlope], [byIntercept], [byRsq]] = ["SLOPE", "INTERCEPT", "RSQ"].map(
        (fn) => spilledBeside([y, x], ([ys, xs]) => `=${fn}(${ys},${xs})`)[0] ?? [],
      );
      assert.ok(
        Math.abs(Number(slope) - Number(bySlope)) <= RELATIVE_TOLERANCE * Math.abs(Number(bySlope)),
        `${label}: slope ${String(slope)} against ${String(bySlope)}`,
      );
      const interceptScale = Math.max(Math.abs(Number(byIntercept)), Math.abs(Number(bySlope) * xCenter));
      assert.ok(
        Math.abs(Number(intercept) - Number(byIntercept)) <= RELATIVE_TOLERANCE * interceptScale,
        `${label}: intercept ${String(intercept)} against ${String(byIntercept)}`,
      );
      assert.ok(Math.abs(Number(rSquared) - Number(byRsq)) <= RELATIVE_TOLERANCE, `${label}: r² ${String(rSquared)} against ${String(byRsq)}`);
    });
  });

  it("LINEST over whole-number x near 1.7E12, as millisecond timestamps are, answers the exact least-squares line", () => {
    const random = seededRandom(baseSeed + 4);
    Array.from({ length: 12 }).forEach(() => {
      const count = 3 + Math.floor(random() * 10);
      const start = pick(random, [1e9, 1e12, 1.7e12, 1e14]);
      const xs = Array.from({ length: count }, () => start + Math.floor(random() * 1000));
      const ys = Array.from({ length: count }, () => Math.floor(random() * 1000));
      const label = `seed ${baseSeed}: ${JSON.stringify([ys, xs])}`;
      const [[slope, intercept] = []] = spilledBeside([column(ys), column(xs)], ([y, x]) => `=LINEST(${y},${x})`);
      const exact = exactLine(xs, ys);
      if (exact === null) return assert.equal(slope, 0, `${label}: x of one value is left out`);
      assert.ok(Math.abs(Number(slope) - exact.slope) <= RELATIVE_TOLERANCE * Math.abs(exact.slope), `${label}: slope ${String(slope)} against ${exact.slope}`);
      const interceptScale = Math.max(Math.abs(exact.intercept), Math.abs(exact.slope * start));
      assert.ok(
        Math.abs(Number(intercept) - exact.intercept) <= RELATIVE_TOLERANCE * interceptScale,
        `${label}: intercept ${String(intercept)} against ${exact.intercept}`,
      );
    });
  });
});

describe(`properties over generated data (seed ${baseSeed})`, () => {
  it("leaves out a column twice another, or of one value, however far from 0 the data is", () => {
    const random = seededRandom(baseSeed + 5);
    Array.from({ length: 12 }).forEach(() => {
      const count = 4 + Math.floor(random() * 8);
      const start = pick(random, [0, 1e3, 1e9, 1e12, 1.7e12]);
      const first = Array.from({ length: count }, () => start + Math.floor(random() * 1000) / pick(random, [1, 8, 10]));
      const second = first.map((value) => 2 * value);
      const flatValue = start + pick(random, [0, 0.1, 7]);
      const flat = first.map(() => flatValue);
      const x = first.map((value, row) => [value, second[row] ?? 0, flat[row] ?? 0]);
      const y = column(Array.from({ length: count }, () => Math.floor(random() * 1000)));
      const [coefficients = []] = spilledBeside([y, x], ([ys, xs]) => `=LINEST(${ys},${xs})`);
      // Coefficients run from the last x to the first: the column of one value, then twice the first.
      assert.deepEqual(coefficients.slice(0, 2), [0, 0], `seed ${baseSeed}: ${JSON.stringify([y, x])}`);
    });
  });

  it("LOGEST's bases are e to LINEST's coefficients over ln y", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: 12 }).forEach(() => {
      const count = 3 + Math.floor(random() * 6);
      const x = column(Array.from({ length: count }, () => Math.round(random() * 100) / 10));
      const y = column(Array.from({ length: count }, () => 1 + Math.round(random() * 500) / 10));
      const logs = y.map(([value]) => [Math.log(Number(value))]);
      const [bases = []] = spilledBeside([y, x], ([ys, xs]) => `=LOGEST(${ys},${xs})`);
      const [line = []] = spilledBeside([logs, x], ([ys, xs]) => `=LINEST(${ys},${xs})`);
      line.forEach((value, index) =>
        assert.ok(Math.abs(Math.exp(Number(value)) - Number(bases[index])) <= 1e-9 * Math.abs(Number(bases[index])), `seed ${baseSeed}`),
      );
    });
  });
});
