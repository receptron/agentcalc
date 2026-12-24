// SIMPSON, CUMTRAPZ and INTEGRATE2 against scipy.integrate over the cases
// tests/tools/generate_sampled_integration_reference.py drew (samples to 1e-12 of their size, a double
// integral to within scipy's own error estimate), their argument rules both ways, and properties over
// generated samples. The generated cases print their seed; rerun one with SAMPLED_INTEGRATION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { integrateDouble, MAX_SURFACE_EVALUATIONS } from "../../src/engine/functions/double-quadrature-math.ts";
import { cumulativeTrapezoid, simpsonArea } from "../../src/engine/functions/sampled-integration-math.ts";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { describeReference, pandasReference } from "./pandasReference.ts";
import { forTrials } from "./seededRandom.ts";

const SEED = Number(process.env["SAMPLED_INTEGRATION_SEED"] ?? 20261212);
const TRIALS = 50;
const SAMPLE_TOLERANCE = 1e-12;
// dblquad's own estimate can be far below what two different quadratures agree to; never ask for less.
const QUADRATURE_FLOOR = 1e-10;
// Tighter than |x − y|'s kink lets the inner quadratures settle without spending the whole budget.
const UNREACHABLE_TOLERANCE = 1e-14;
// INTEGRATE2's default tolerance, as quad's epsabs and epsrel.
const DEFAULT_TOLERANCE = 1.49e-8;

interface IntegrationCase {
  function: string;
  [key: string]: unknown;
}

const isIntegrationCase = (value: unknown): value is IntegrationCase =>
  typeof value === "object" && value !== null && "function" in value && typeof value.function === "string";
const numbers = (value: unknown): number[] => (Array.isArray(value) ? value.filter((item): item is number => typeof item === "number") : []);
const close = (actual: CellValue | undefined, expected: number, tolerance: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance;

/** A fixture limit as a formula argument: a number, "inf" text, or a LAMBDA of x. */
function limitText(limit: unknown): string {
  if (typeof limit === "number") return String(limit);
  if (typeof limit === "string") return `"${limit}"`;
  return typeof limit === "object" && limit !== null && "excel" in limit ? `LAMBDA(x, ${String(limit.excel)})` : "";
}

function checkSampled(each: IntegrationCase): void {
  const y = numbers(each["y"]);
  const x = Array.isArray(each["x"]) ? numbers(each["x"]) : undefined;
  const rows: StoredCellValue[][] = y.map((value, i) => [value, x?.[i] ?? ""]);
  const ranges = x === undefined ? `A1:A${y.length}` : `A1:A${y.length}, B1:B${y.length}`;
  const largest = Math.max(1, ...y.map(Math.abs), ...(x ?? []).map(Math.abs)) ** 2;
  const simpson = spilledBeside(`=SIMPSON(${ranges})`, rows)[0]?.[0];
  assert.ok(close(simpson, Number(each["simpson"]), SAMPLE_TOLERANCE * largest), `SIMPSON ${String(simpson)} vs ${String(each["simpson"])}`);
  const cumulative = spilledBeside(`=CUMTRAPZ(${ranges})`, rows).map((row) => row[0]);
  const expected = numbers(each["cumulative"]);
  assert.equal(cumulative.length, expected.length);
  expected.forEach((value, i) =>
    assert.ok(close(cumulative[i], value, SAMPLE_TOLERANCE * largest * y.length), `point ${i}: ${String(cumulative[i])} vs ${value}`),
  );
}

function checkDouble(each: IntegrationCase): void {
  const [a, b] = Array.isArray(each["outer"]) ? each["outer"] : [];
  const [g, h] = Array.isArray(each["inner"]) ? each["inner"] : [];
  const formula = `=INTEGRATE2(LAMBDA(x, y, ${String(each["body"])}), ${limitText(a)}, ${limitText(b)}, ${limitText(g)}, ${limitText(h)}, , "error")`;
  const [value, error] = spilledBeside(formula, [[0]])[0] ?? [];
  const tolerance = Math.max(Number(each["error"]), QUADRATURE_FLOOR * Math.max(1, Math.abs(Number(each["value"]))));
  assert.ok(close(value, Number(each["value"]), tolerance), `${formula}: ${String(value)} vs ${String(each["value"])}`);
  assert.ok(typeof error === "number" && error >= 0);
}

const nameOf = (each: IntegrationCase): string =>
  each.function === "INTEGRATE2"
    ? `INTEGRATE2 ${String(each["body"])} over ${JSON.stringify(each["outer"])}, ${JSON.stringify(each["inner"])}`
    : `SIMPSON and CUMTRAPZ, ${numbers(each["y"]).length} points, ${each["x"] === null ? "unit spacing" : "positions"}`;

describeReference(
  "SIMPSON, CUMTRAPZ and INTEGRATE2 against scipy.integrate",
  pandasReference("sampled-integration-reference.json", isIntegrationCase),
  nameOf,
  (each) => (each.function === "INTEGRATE2" ? checkDouble(each) : checkSampled(each)),
);

describe("sampled integration arguments", () => {
  const cases: [string, CellValue][] = [
    ["=SIMPSON({1;2;3}, {0;1})", "#N/A"],
    ["=CUMTRAPZ({1;2;3}, {0;1})", "#N/A"],
    ["=SIMPSON(5)", 0],
    ["=SIMPSON({1;3}, {0;2})", 4],
    ["=SIMPSON({1;4;9})", 26 / 3],
    ['=SIMPSON({1;"a";3})', "#VALUE!"],
    ["=INTEGRATE2(LAMBDA(x, y, x*y), 0, 1, 0, LAMBDA(x, x))", 0.125],
    ["=INTEGRATE2(LAMBDA(x, y, 1), 0, 1, 0, 1, 0)", "#NUM!"],
    ['=INTEGRATE2(LAMBDA(x, y, 1), 0, 1, 0, 1, , "both")', "#VALUE!"],
    ["=INTEGRATE2(LAMBDA(x, x), 0, 1, 0, 1)", "#VALUE!"],
    ["=INTEGRATE2(LAMBDA(x, y, NA()), 0, 1, 0, 1)", "#N/A"],
    ["=INTEGRATE2(LAMBDA(x, y, 1), 0, 1, 0, LAMBDA(x, 1/0))", "#DIV/0!"],
    ["=INTEGRATE2(LAMBDA(x, y, 1), 0, 1, 1, 1)", 0],
  ];
  cases.forEach(([formula, expected]) => {
    it(formula, () => {
      const answer = formulaValue(formula);
      if (typeof expected === "number") assert.ok(close(answer, expected, 1e-12), `${String(answer)}`);
      else assert.equal(answer, expected);
    });
  });

  it("keeps a row series a row", () => assert.deepEqual(spilledBeside("=CUMTRAPZ(A1:C1)", [[1, 3, 5]]), [[0, 2, 6]]));

  it("stops a double integral that does not settle within its budget of evaluations, telling each to the meter", () => {
    const told = { steps: 0 };
    const tell = (steps: number): void => {
      told.steps += steps;
    };
    const answer = integrateDouble((x, y) => Math.sqrt(Math.abs(x - y)), { lower: 0, upper: 1 }, { lower: 0, upper: 1 }, UNREACHABLE_TOLERANCE, tell);
    assert.equal(answer, NUM_ERROR);
    assert.equal(told.steps, MAX_SURFACE_EVALUATIONS);
  });

  it("settles an integrable singularity on an edge within the budget", () => {
    const cases: [(x: number, y: number) => number, number][] = [
      [(x, y) => Math.sqrt(x * y), 4 / 9],
      [(x, y) => Math.sqrt(x) + Math.sqrt(y), 4 / 3],
    ];
    cases.forEach(([f, exact]) => {
      const answer = integrateDouble(f, { lower: 0, upper: 1 }, { lower: 0, upper: 1 }, DEFAULT_TOLERANCE);
      assert.ok(!isSpreadsheetErrorValue(answer) && Math.abs(answer.value - exact) <= answer.error + DEFAULT_TOLERANCE * exact, JSON.stringify(answer));
    });
  });

  it("answers #NUM! for a divergent double integral", () =>
    assert.equal(
      integrateDouble((x, y) => 1 / (x * y), { lower: 0, upper: 1 }, { lower: 0, upper: 1 }, 1.49e-8),
      NUM_ERROR,
    ));

  it("answers the first error the integrand gives", () => {
    const answer = integrateDouble((x) => (x > 0.5 ? NA_ERROR : 1), { lower: 0, upper: 1 }, { lower: 0, upper: 1 }, 1.49e-8);
    assert.equal(answer, NA_ERROR);
  });
});

const drawn = (random: () => number, length: number): number[] => Array.from({ length }, () => Math.round((random() - 0.5) * 2000) / 100);
const risingPositions = (random: () => number, length: number): number[] => {
  const total = { value: random() * 10 };
  return Array.from({ length }, () => (total.value += 0.1 + random() * 2));
};

describe(`sampled integration properties (seed ${SEED})`, () => {
  it("SIMPSON is exact for a cubic over an odd number of evenly spaced points, and for a quadratic over an even number", () =>
    forTrials(SEED, TRIALS, (random) => {
      const n = 3 + Math.floor(random() * 20);
      const [cubic, b, c, d] = drawn(random, 4);
      const a = n % 2 === 1 ? (cubic ?? 0) : 0;
      const step = 0.1 + random();
      const x = Array.from({ length: n }, (_, i) => i * step);
      const f = (t: number): number => a * t ** 3 + (b ?? 0) * t ** 2 + (c ?? 0) * t + (d ?? 0);
      const end = (n - 1) * step;
      const exact = (a * end ** 4) / 4 + ((b ?? 0) * end ** 3) / 3 + ((c ?? 0) * end ** 2) / 2 + (d ?? 0) * end;
      const area = simpsonArea(x.map(f), x);
      assert.ok(typeof area === "number" && Math.abs(area - exact) <= 1e-9 * Math.max(1, Math.abs(exact)), `${n} points: ${area} vs ${exact}`);
    }));

  it("CUMTRAPZ starts at 0 and its steps are TRAPEZOID's areas between neighbours", () =>
    forTrials(SEED + 1, TRIALS, (random) => {
      const n = 1 + Math.floor(random() * 20);
      const [y, x] = [drawn(random, n), risingPositions(random, n)];
      const running = cumulativeTrapezoid(y, x);
      assert.ok(Array.isArray(running) && running[0] === 0);
      running.slice(1).forEach((value, i) => {
        const step = (((x[i + 1] ?? 0) - (x[i] ?? 0)) * ((y[i] ?? 0) + (y[i + 1] ?? 0))) / 2;
        assert.ok(Math.abs(value - (running[i] ?? 0) - step) <= 1e-9 * Math.max(1, Math.abs(value)));
      });
    }));

  it("INTEGRATE2 of a product over a rectangle is the product of the one-dimensional integrals", () =>
    forTrials(SEED + 2, TRIALS / 5, (random) => {
      const [p, q] = [1 + Math.floor(random() * 4), 1 + Math.floor(random() * 4)];
      const [a, b] = [random(), 1 + random()];
      const answer = integrateDouble((x, y) => x ** p * y ** q, { lower: 0, upper: a }, { lower: 0, upper: b }, 1.49e-8);
      const exact = (a ** (p + 1) / (p + 1)) * (b ** (q + 1) / (q + 1));
      assert.ok(!isSpreadsheetErrorValue(answer) && Math.abs(answer.value - exact) <= 1e-12 * Math.max(1, exact), JSON.stringify(answer));
    }));
});
