// Student's t quantile near p = ½, where the answer is small and a Newton step on the tail, close to ½, cannot
// resolve it. Checked against mpmath (tests/tools/generate_student_quantile_reference.py: the quantile at
// 400 bits for the double p the engine reads, and the mass P(0 < T < t) it now solves), the issue's example, and
// generated p. Generated cases print their seed; rerun one with STUDENT_QUANTILE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valuesOf } from "./formulaColumns.ts";
import { referenceCases } from "./referenceFixture.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { studentDensity, studentQuantile } from "../../src/engine/functions/distribution-math.ts";
import { erf } from "../../src/engine/functions/engineering-math.ts";
import { LARGE_DF, studentCentralMass } from "../../src/engine/functions/student-central-mass-math.ts";

// The root inherits the mass's own error. The incomplete beta forms it as e^(½ ln x + …), and near t = 1e-16 ln x
// is below −70, whose rounding e^y carries as a relative error of several tens of ulps. Generated ν start near ½:
// below that the beta's small shape ν/2 costs far more digits, in the tail and the mass alike (#152).
const QUANTILE_TOLERANCE = 2e-14;
// e^y carries y's absolute error as a relative one, so a mass reached through a logarithm far below 0
// may be off by a few ulps of that logarithm.
const MASS_TOLERANCE = 1e-14;
const LOGARITHM_ULPS = 4;
const TRIALS = 300;
// Below this |½ − p| the series' first omitted term, of order (½ − p)⁴, is far under the tolerance.
const SERIES_RANGE = 1e-5;
const SMALLEST_EXPONENT = -16;
const FREEDOM_EXPONENTS = { low: -0.3, span: 10 };
const GRID_POINTS = 50;
// At this ν the t mass differs from the normal's by O(1/ν), far below rounding.
const HUGE_DF = 1e300;
const NORMAL_LIMIT_TOLERANCE = 1e-15;

interface QuantileCase {
  kind: string;
  p: number;
  df: number;
  t: number;
}
interface MassCase {
  t: number;
  df: number;
  mass: number;
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const hasNumbers = (value: object, keys: readonly string[]): boolean => keys.every((key) => typeof Reflect.get(value, key) === "number");
const QUANTILE_KINDS = ["quantile", "inverse", "twoTailed"];
const isQuantileCase = (value: unknown): value is QuantileCase =>
  isObject(value) && QUANTILE_KINDS.includes(String(Reflect.get(value, "kind"))) && hasNumbers(value, ["p", "df", "t"]);
const isMassCase = (value: unknown): value is MassCase => isObject(value) && Reflect.get(value, "kind") === "mass" && hasNumbers(value, ["t", "df", "mass"]);
const isReferenceCase = (value: unknown): value is QuantileCase | MassCase => isQuantileCase(value) || isMassCase(value);

const referenceCaseList = referenceCases("student-quantile-reference.json", isReferenceCase);
const quantileCases = referenceCaseList.filter(isQuantileCase);
const massCases = referenceCaseList.filter(isMassCase);
const casesOf = (kind: string): QuantileCase[] => quantileCases.filter((testCase) => testCase.kind === kind);

const relativeError = (actual: number, expected: number): number => (expected === 0 ? Math.abs(actual) : Math.abs(actual - expected) / Math.abs(expected));
const assertClose = (actual: unknown, expected: number, label: string, tolerance = QUANTILE_TOLERANCE): void =>
  assert.ok(typeof actual === "number" && relativeError(actual, expected) <= tolerance, `${label}: ${String(actual)} against ${expected}`);
const massTolerance = (mass: number): number => MASS_TOLERANCE + Math.abs(Math.log(mass)) * LOGARITHM_ULPS * Number.EPSILON;

describe("the t quantile near ½ against mpmath", () => {
  it("matches studentQuantile", () => {
    casesOf("quantile").forEach(({ p, df, t }) => assertClose(studentQuantile(p, df), t, `p=${p} df=${df}`));
  });
  // p comes from a cell: a literal in a formula keeps fifteen digits, as Excel's do.
  it("matches T.INV and T.INV.2T", () => {
    casesOf("inverse").forEach(({ p, df, t }) => assertClose(valuesOf([`=T.INV(A1,${df})`], [[p]])[0], t, `T.INV(${p},${df})`));
    casesOf("twoTailed").forEach(({ p, df, t }) => assertClose(valuesOf([`=T.INV.2T(A1,${df})`], [[p]])[0], t, `T.INV.2T(${p},${df})`));
  });
  it("matches the mass between 0 and t", () => {
    massCases.forEach(({ t, df, mass }) => assertClose(studentCentralMass(t, df), mass, `t=${t} df=${df}`, massTolerance(mass)));
  });
  it("answers the issue's example, which was half the true t", () => {
    const p = 0.49999999999999994;
    const reference = casesOf("quantile").find((testCase) => testCase.p === p && testCase.df === 7);
    assert.ok(reference !== undefined, "the fixture holds the issue's example");
    assertClose(studentQuantile(p, 7), reference.t, "studentQuantile(0.49999999999999994, 7)");
  });
});

describe("the mass P(0 < T < t)", () => {
  it("is 0 at 0, ½ at infinity and NaN for NaN, under either ν route", () => {
    [1, LARGE_DF].forEach((df) => {
      assert.ok(Object.is(studentCentralMass(0, df), 0), `df=${df}`);
      assert.equal(studentCentralMass(Number.POSITIVE_INFINITY, df), 0.5, `df=${df}`);
      assert.ok(Number.isNaN(studentCentralMass(Number.NaN, df)), `df=${df}`);
    });
  });
  it("stays positive for a t whose square underflows, under either ν route", () => {
    [1, LARGE_DF].forEach((df) => assert.ok(studentCentralMass(1e-300, df) > 0, `df=${df}`));
  });
  // The incomplete beta loses digits as ν grows and gives NaN near the largest number; the normal limit does not.
  it("is the normal's ½·erf(t/√2) for ν near the largest number", () => {
    [1e-10, 0.3, 3, 40].forEach((t) => assertClose(studentCentralMass(t, HUGE_DF), 0.5 * erf(t * Math.SQRT1_2), `t=${t}`, NORMAL_LIMIT_TOLERANCE));
  });
  it("rises with t", () => {
    const points = [1e-200, 1e-20, 1e-5, 0.1, 0.5, 1, 4, 100];
    [0.5, 3, 1e5, LARGE_DF].forEach((df) => {
      const masses = points.map((t) => studentCentralMass(t, df));
      masses.slice(1).forEach((mass, index) => assert.ok(mass > (masses[index] ?? Number.NaN), `df=${df} t=${points[index + 1]}`));
    });
  });
});

describe("the switch at ¼ and the middle", () => {
  it("is 0, not −0, at ½", () => {
    [0.5, 1, 7, LARGE_DF].forEach((df) => assert.ok(Object.is(studentQuantile(0.5, df), 0), `df=${df}`));
  });
  // At such ν the tail at t = 1 rounds across q, so a bracket taken from the tail would cut the root off.
  it("brackets the root by the mass for a ν far below 1", () => {
    const p = 0.49999999999999994;
    [1e-18, 5e-18, 5.2e-18, 5.4e-18].forEach((df) => assertClose(studentCentralMass(-studentQuantile(p, df), df), 0.5 - p, `df=${df}`));
  });
  // Not in order between neighbours: the tail's Newton steps outside already reverse at that spacing.
  it("agrees across ¼ and ¾", () => {
    [0.5, 1, 7, 1e6, LARGE_DF].forEach((df) => {
      [0.25, 0.75].forEach((edge) => {
        const at = studentQuantile(edge, df);
        [edge - edge * Number.EPSILON, edge + edge * Number.EPSILON].forEach((p) => assertClose(studentQuantile(p, df), at, `df=${df} p=${p}`));
      });
    });
  });
});

const seed = Number(process.env["STUDENT_QUANTILE_SEED"] ?? Date.now() % 1_000_000);
console.log(`studentCentralQuantile seed: ${seed}`);

const drawFreedom = (random: Random): number => 10 ** (FREEDOM_EXPONENTS.low + FREEDOM_EXPONENTS.span * random());
/** A p within SERIES_RANGE of ½, on either side. */
const drawNearHalf = (random: Random): number => {
  const distance = SERIES_RANGE * 10 ** (SMALLEST_EXPONENT * random());
  return random() < 0.5 ? 0.5 - distance : 0.5 + distance;
};

/** −t solves P(0 < T < u) = d; to two terms u = (d/f₀)·(1 + (ν + 1)/(6ν)·(d/f₀)²), f₀ the density at 0. */
const seriesQuantile = (p: number, df: number): number => {
  const ratio = (p - 0.5) / studentDensity(0, df);
  return ratio * (1 + ((df + 1) / (6 * df)) * ratio * ratio);
};

describe(`generated p near ½ (seed ${seed})`, () => {
  it("agrees with the series in ½ − p", () => {
    forTrials(seed, TRIALS, (random) => {
      const [p, df] = [drawNearHalf(random), drawFreedom(random)];
      assertClose(studentQuantile(p, df), seriesQuantile(p, df), `p=${p} df=${df}`);
    });
  });
  it("puts |½ − p| between 0 and the answer", () => {
    forTrials(seed, TRIALS, (random) => {
      const [p, df] = [0.25 + 0.5 * random(), drawFreedom(random)];
      if (p === 0.5) return;
      assertClose(studentCentralMass(Math.abs(studentQuantile(p, df)), df), Math.abs(0.5 - p), `p=${p} df=${df}`);
    });
  });
  it("mirrors exactly across ½ and rises through the middle", () => {
    forTrials(seed, TRIALS / GRID_POINTS, (random) => {
      const df = drawFreedom(random);
      const grid = Array.from({ length: GRID_POINTS }, () => 0.25 + 0.25 * random()).sort((a, b) => a - b);
      const answers = grid.map((p) => studentQuantile(p, df));
      grid.forEach((p, index) => assert.ok(Object.is(studentQuantile(1 - p, df), -(answers[index] ?? Number.NaN)), `p=${p} df=${df}`));
      answers.slice(1).forEach((t, index) => assert.ok(t >= (answers[index] ?? Number.NaN), `df=${df} at p=${grid[index + 1]}`));
    });
  });
});
