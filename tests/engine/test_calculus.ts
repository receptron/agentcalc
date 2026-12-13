// TRAPEZOID and GRADIENT, which Excel does not have. Checked against numpy (the fixture written by
// tests/tools/generate_calculus_reference.py), the argument rules both ways, and properties over
// generated series that hold whatever numpy answers: exact on straight lines (and GRADIENT inside on
// parabolas), additive over a split, sign-flipping when the samples are read backwards. Generated
// cases print their seed; rerun one with CALCULUS_TEST_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valuesOf } from "./formulaColumns.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { gradient, trapezoidArea } from "../../src/engine/functions/calculus-math.ts";
import type { CellValue } from "../../src/engine/types.ts";

const RELATIVE_TOLERANCE = 1e-12;
const GENERATED_SERIES = 200;
const LONGEST_SERIES = 40;
const SEED = Number(process.env["CALCULUS_TEST_SEED"] ?? Date.now() % 1_000_000);

interface ReferenceCase {
  formula: string;
  columns: number[][];
  values: string[];
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const isNumbers = (value: unknown): boolean => Array.isArray(value) && value.every((cell) => typeof cell === "number");
const isReferenceCase = (value: unknown): value is ReferenceCase =>
  isObject(value) &&
  typeof Reflect.get(value, "formula") === "string" &&
  Array.isArray(Reflect.get(value, "columns")) &&
  [Reflect.get(value, "columns")].flat().every(isNumbers) &&
  isObject(Reflect.get(value, "values")) &&
  [Reflect.get(value, "values")].flat().every((cell) => typeof cell === "string");

const isClose = (actual: unknown, expected: number, scale = Math.abs(expected)): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= RELATIVE_TOLERANCE * scale;

const matches = (actual: CellValue | undefined, expected: string): boolean =>
  expected.startsWith("#") ? String(actual) === expected : isClose(actual, Number(expected), Math.abs(Number(expected)) + Number.MIN_VALUE);

/** The sum of the trapezoids' magnitudes: the scale a reordered sum's rounding is measured against. */
const areaScale = (values: number[], positions: number[]): number =>
  positions
    .slice(1)
    .reduce((sum, position, index) => sum + Math.abs((position - (positions[index] ?? 0)) * ((values[index] ?? 0) + (values[index + 1] ?? 0))), 0);

const answersOf = ({ formula, columns }: ReferenceCase): CellValue[] => {
  const height = Math.max(...columns.map((column) => column.length));
  const rows = Array.from({ length: height }, (_, row) => columns.map((column) => column[row] ?? ""));
  return spilledBeside(formula, rows).flat();
};

describe("against numpy", () => {
  const cases = referenceCases("calculus-reference.json", isReferenceCase);

  it("answers every GRADIENT case of the fixture, point by point", () => {
    cases
      .filter(({ formula }) => formula.startsWith("=GRADIENT"))
      .forEach((test) => {
        const answer = answersOf(test);
        assert.equal(answer.length, test.values.length, test.formula);
        test.values.forEach((expected, index) =>
          assert.ok(matches(answer[index], expected), `${test.formula} ${JSON.stringify(test.columns)}: ${String(answer[index])} vs ${expected}`),
        );
      });
  });

  it("answers every TRAPEZOID case of the fixture, within rounding of the sum of the trapezoids", () => {
    cases
      .filter(({ formula }) => formula.startsWith("=TRAPEZOID"))
      .forEach(({ formula, columns, values }) => {
        const [values0 = [], positions = values0.map((_, index) => index)] = columns;
        const [answer] = valuesOf([formula], columns);
        const [expected = ""] = values;
        const ok = expected.startsWith("#") ? String(answer) === expected : isClose(answer, Number(expected), areaScale(values0, positions));
        assert.ok(ok, `${formula} ${JSON.stringify(columns)}: ${String(answer)} vs ${expected}`);
      });
  });

  it("covers uneven, backwards and repeated positions, overflow, and a single point", () => {
    assert.ok(cases.some(({ values }) => values.includes("#DIV/0!")));
    assert.ok(cases.some(({ values }) => values.includes("#NUM!")));
    assert.ok(cases.some(({ columns }) => (columns[1] ?? []).some((position, index, all) => index > 0 && position < (all[index - 1] ?? 0))));
    assert.ok(cases.some(({ columns }) => (columns[0] ?? []).length === 1));
  });
});

describe("argument rules", () => {
  it("answers the documented examples", () => {
    assert.deepEqual(
      valuesOf(
        ["=TRAPEZOID(A1:A3, B1:B3)", "=TRAPEZOID(A1:A3)", "=TRAPEZOID(A1:A3,)", "=TRAPEZOID(A1)"],
        [
          [1, 2, 3],
          [0, 1, 2],
        ],
      ),
      [4, 4, 4, 0],
    );
    assert.deepEqual(spilledBeside("=GRADIENT(A1:A4)", [[1], [4], [9], [16]]), [[3], [4], [6], [7]]);
  });

  it("lays GRADIENT out along the series, a row for a row", () => {
    assert.deepEqual(
      spilledBeside("=GRADIENT(A1:D1, A2:D2)", [
        [1, 4, 9, 16],
        [0, 1, 2, 3],
      ]),
      [[3, 4, 6, 7]],
    );
    assert.deepEqual(spilledBeside("=GRADIENT({1,4,9})", [[0]]), [[3, 4, 5]]);
  });

  it("reads positions laid out the other way, and text that is a number", () => {
    const rows = [
      [1, '="1"', 0, 1, 2],
      [2, '="2"', "", "", ""],
      [3, '="3"', "", "", ""],
    ];
    assert.deepEqual(spilledBeside("=TRAPEZOID(A1:A3, C1:E1)", rows), [[4]]);
    assert.deepEqual(spilledBeside("=TRAPEZOID(B1:B3)", rows), [[4]]);
  });

  it("is #VALUE! for a blank, text, a table, or GRADIENT of one point", () => {
    const columns = [
      [1, 2, 3],
      [1, "", 3],
      [1, "a", 3],
    ];
    assert.deepEqual(
      valuesOf(["=TRAPEZOID(B1:B3)", "=TRAPEZOID(C1:C3)", "=TRAPEZOID(A1:B3)", "=GRADIENT(A1)", "=TRAPEZOID(A1:A3, B1:B3)"], columns).map(String),
      ["#VALUE!", "#VALUE!", "#VALUE!", "#VALUE!", "#VALUE!"],
    );
  });
});

describe("argument rules", () => {
  it("answers an error cell's error, and #N/A for positions of another length", () => {
    assert.deepEqual(
      valuesOf(
        ["=TRAPEZOID(A1:A3, B1:B2)", "=GRADIENT(A1:A3, B1:B4)", "=TRAPEZOID(C1:C3)", "=GRADIENT(A1:A3, C1:C3)"],
        [
          [1, 2, 3],
          [0, 1, 2, 3],
          [1, "=1/0", 3],
        ],
      ).map(String),
      ["#N/A", "#N/A", "#DIV/0!", "#DIV/0!"],
    );
  });

  it("is #DIV/0! where GRADIENT divides by a step of 0, and #NUM! past the largest number", () => {
    assert.deepEqual(gradient([1, 2, 3, 4], [0, 0, 1, 2]).toString(), "#DIV/0!,#DIV/0!,1,1");
    assert.equal(String(trapezoidArea([1e308, 1e308], [0, 10])), "#NUM!");
    assert.equal(String(trapezoidArea([1, 2], [0])), "#N/A");
    assert.equal(String(gradient([], [])), "#VALUE!");
  });
});

/** A sorted (or, half the time, reversed) set of distinct positions. */
function positionsFor(random: Random, length: number): number[] {
  const start = random() * 20 - 10;
  const steps = Array.from({ length }, () => 0.05 + random() * 3);
  const positions = steps.map((_, index) => start + steps.slice(0, index).reduce((sum, step) => sum + step, 0));
  return random() < 0.5 ? positions : positions.toReversed();
}

const near = (actual: unknown, expected: number, scale: number): boolean => typeof actual === "number" && Math.abs(actual - expected) <= 1e-9 * scale;

describe(`over generated series (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const series = Array.from({ length: GENERATED_SERIES }, () => {
    const length = 2 + Math.floor(random() * (LONGEST_SERIES - 1));
    return { positions: positionsFor(random, length), a: random() * 10 - 5, b: random() * 10 - 5, c: random() * 4 - 2 };
  });

  it("TRAPEZOID is exact on a straight line, and GRADIENT is its slope at every point", () => {
    series.forEach(({ positions, a, b }) => {
      const values = positions.map((x) => a + b * x);
      const first = positions[0] ?? 0;
      const last = positions.at(-1) ?? 0;
      const exact = a * (last - first) + (b / 2) * (last * last - first * first);
      assert.ok(near(trapezoidArea(values, positions), exact, areaScale(values, positions) + 1), `seed ${SEED}`);
      const rates = gradient(values, positions);
      assert.ok(Array.isArray(rates) && rates.every((rate) => near(rate, b, 1 + Math.abs(a) + Math.abs(b) * 100)), `seed ${SEED}`);
    });
  });

  it("GRADIENT is exact inside on a parabola, uneven steps included", () => {
    series.forEach(({ positions, a, b, c }) => {
      const values = positions.map((x) => a + b * x + c * x * x);
      const rates = gradient(values, positions);
      assert.ok(Array.isArray(rates), `seed ${SEED}`);
      positions.slice(1, -1).forEach((x, index) => assert.ok(near(rates[index + 1], b + 2 * c * x, 1e3), `seed ${SEED} at ${x}`));
    });
  });

  it("TRAPEZOID adds over a split point, and flips sign read backwards", () => {
    series.forEach(({ positions, a, b, c }) => {
      const values = positions.map((x) => Math.sin(a * x) + b + c * x);
      const split = Math.floor(positions.length / 2);
      const whole = trapezoidArea(values, positions);
      const halves = [trapezoidArea(values.slice(0, split + 1), positions.slice(0, split + 1)), trapezoidArea(values.slice(split), positions.slice(split))];
      const scale = areaScale(values, positions) + 1;
      assert.ok(typeof whole === "number" && halves.every((half) => typeof half === "number"), `seed ${SEED}`);
      assert.ok(
        near(
          halves.reduce((sum: number, half) => sum + Number(half), 0),
          whole,
          scale,
        ),
        `seed ${SEED}`,
      );
      assert.ok(near(trapezoidArea(values.toReversed(), positions.toReversed()), -whole, scale), `seed ${SEED}`);
    });
  });

  it("the sheet answers what the rules answer, unit spacing included", () => {
    series.slice(0, 20).forEach(({ positions, a }) => {
      const values = positions.map((x) => Math.round(a * x * 100) / 100);
      const [area, unit] = valuesOf([`=TRAPEZOID(A1:A${values.length}, B1:B${values.length})`, `=TRAPEZOID(A1:A${values.length})`], [values, positions]);
      assert.equal(area, trapezoidArea(values, positions), `seed ${SEED}`);
      assert.equal(unit, trapezoidArea(values), `seed ${SEED}`);
    });
  });
});
