// Student's t CDF at a small ν, where P(T ≤ x) for x > 0 was 1 − P(T > x): a tail near ½ that holds only absolute
// digits, rounded a second time (#165, #351). Checked against mpmath (tests/tools/generate_student_lower_tail_reference.py)
// on both sides of x = 0, through the issues' DIST and KS.1SAMP examples, against the route rule itself, and through
// ln(x²/ν) and ln(1 − x), whose low parts the mass reads past its turn.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valuesOf } from "./formulaColumns.ts";
import { referenceCases } from "./referenceFixture.ts";
import { studentCdf, studentQuantile, studentTwoTailQuantile, studentUpperTail } from "../../src/engine/functions/distribution-math.ts";
import { nextAfter } from "../../src/engine/functions/double-double-math.ts";
import { logsOfRatioShare } from "../../src/engine/functions/ratio-share-math.ts";
import { logSquareRatio } from "../../src/engine/functions/square-ratio-log-math.ts";
import { studentCentralMass } from "../../src/engine/functions/student-central-mass-math.ts";
import { CENTRAL_MASS_DF_BELOW, isCentralMassRoute } from "../../src/engine/functions/student-lower-tail-route-math.ts";

// Above ½ the answer is ½ + a mass far smaller than ½, so the sum rounds once and lands within a unit.
const MASS_SIDE_UNITS = 1;
// Below ½ it is the upper tail's incomplete beta as before, which keeps only absolute digits near ½.
const TAIL_SIDE_UNITS = 64;
const MANTISSA_BITS = 52;
const KS_SAMPLE_SIZE = 10;
const HALF = 0.5;
// #347's bound, below which the mass was already taken, and this one, written out so a moved bound shows here.
const EARLIER_BOUND = 1e-4;
const MEASURED_BOUND = 0.03;
const BOUND_NEIGHBOURS = { below: 0.0299, above: 0.0301 };
// The pairs keep ln 2 times the exponent far past a double; the mantissas' logs, below 1, each add an ulp of their own.
const PAIR_ROOM = 2 * Number.EPSILON;
// Codex's pair across the old ¼ switch, at a ν above the bound: the CDF stepped down there.
const STEP_PAIR = { lower: 2.7004117814072315e304, upper: 2.700411781407232e304, df: 0.000983 };
const ADJACENT_PAIRS = 64;

interface CdfCase {
  x: number;
  df: number;
  cdf: number;
  logRatio: number;
  logRatioLow: number;
  logComplement: number;
  logComplementLow: number;
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const CASE_KEYS = ["x", "df", "cdf", "logRatio", "logRatioLow", "logComplement", "logComplementLow"];
const isCdfCase = (value: unknown): value is CdfCase => isObject(value) && CASE_KEYS.every((key) => typeof Reflect.get(value, key) === "number");
const cases = referenceCases("student-lower-tail-reference.json", isCdfCase);
const [example] = cases;

const unitOf = (value: number): number => 2 ** (Math.floor(Math.log2(Math.abs(value))) - MANTISSA_BITS);
const unitsApart = (answer: number, expected: number): number => Math.abs(answer - expected) / unitOf(expected);

describe("Student's t CDF at a small ν (#165, #351)", () => {
  it("answers the issue's DIST example, the CDF at 1E129 and the SF at −1E129, as the rounded value", () => {
    assert.ok(example !== undefined && example.x > 0);
    assert.deepEqual(valuesOf(['=DIST("t",1E129,{1E-13,0,1},"cdf")', '=DIST("t",-1E129,{1E-13,0,1},"sf")']), [example.cdf, example.cdf]);
  });

  it("gives KS.1SAMP the rounded CDF as its statistic", () => {
    assert.ok(example !== undefined);
    const sample = Array.from({ length: KS_SAMPLE_SIZE }, () => example.x);
    assert.deepEqual(valuesOf(['=INDEX(KS.1SAMP(A1:A10,"t",{1E-13,0,1}),1,2)'], [sample]), [example.cdf]);
  });

  it("is within a unit of mpmath above ½, at generated x > 0", () => {
    cases
      .filter(({ x }) => x > 0)
      .forEach(({ x, df, cdf }) => {
        const answer = studentCdf(x, df);
        assert.ok(unitsApart(answer, cdf) <= MASS_SIDE_UNITS, `x ${x}, ν ${df}: ${answer} against ${cdf}`);
      });
  });

  it("keeps the upper tail below ½, at generated x < 0", () => {
    cases
      .filter(({ x }) => x < 0)
      .forEach(({ x, df, cdf }) => {
        const answer = studentCdf(x, df);
        assert.ok(unitsApart(answer, cdf) <= TAIL_SIDE_UNITS, `x ${x}, ν ${df}: ${answer} against ${cdf}`);
      });
  });
});

describe("isCentralMassRoute", () => {
  it("takes the mass only below the ν bound", () => {
    assert.equal(isCentralMassRoute(1e-13), true);
    assert.equal(isCentralMassRoute(EARLIER_BOUND), true);
    assert.equal(isCentralMassRoute(Number.MIN_VALUE), true);
    assert.equal(isCentralMassRoute(nextAfter(CENTRAL_MASS_DF_BELOW, 0)), true);
    assert.equal(isCentralMassRoute(CENTRAL_MASS_DF_BELOW), false);
    assert.equal(isCentralMassRoute(1), false);
  });

  it("keeps 1 − tail for a NaN or infinite ν, so an error answer stays one", () => {
    assert.equal(isCentralMassRoute(Number.NaN), false);
    assert.equal(isCentralMassRoute(Number.POSITIVE_INFINITY), false);
  });

  it("sits at the measured bound, above the earlier one, so the ν #351 names take the mass", () => {
    assert.equal(CENTRAL_MASS_DF_BELOW, MEASURED_BOUND);
    assert.equal(isCentralMassRoute(BOUND_NEIGHBOURS.below), true);
    assert.equal(isCentralMassRoute(nextAfter(MEASURED_BOUND, 0)), true);
    assert.equal(isCentralMassRoute(MEASURED_BOUND), false);
    assert.equal(isCentralMassRoute(BOUND_NEIGHBOURS.above), false);
  });
});

describe("studentCdf's route through the rule", () => {
  it("answers ½ + mass below the bound and 1 − tail from it up", () => {
    const below = nextAfter(CENTRAL_MASS_DF_BELOW, 0);
    [10, 1e300].forEach((x) => {
      assert.equal(studentCdf(x, below), HALF + studentCentralMass(x, below));
      assert.equal(studentCdf(x, CENTRAL_MASS_DF_BELOW), 1 - studentUpperTail(x, CENTRAL_MASS_DF_BELOW));
    });
  });

  it("takes no step down from a switch between forms, at the old switch and near the largest double", () => {
    assert.ok(studentCdf(STEP_PAIR.upper, STEP_PAIR.df) >= studentCdf(STEP_PAIR.lower, STEP_PAIR.df));
    const below = nextAfter(CENTRAL_MASS_DF_BELOW, 0);
    Array.from({ length: ADJACENT_PAIRS }, (_, k) => Number.MAX_VALUE / 2 ** k).forEach((x) => {
      assert.ok(studentCdf(x, below) >= studentCdf(nextAfter(x, 0), below), `x ${x}`);
    });
  });
});

describe("ln(x²/ν) and ln(1 − x) with their low parts", () => {
  const pairGap = (hi: number, lo: number, expectedHi: number, expectedLo: number): number => Math.abs(hi - expectedHi + (lo - expectedLo));

  it("keeps ln(x²/ν) to within a few ulps of 1, not of its own size, with the plain double as its high part", () => {
    cases.forEach(({ x, df, logRatio, logRatioLow }) => {
      const { hi, lo } = logSquareRatio(Math.abs(x), df);
      assert.equal(hi, 2 * Math.log(Math.abs(x)) - Math.log(df));
      assert.ok(pairGap(hi, lo, logRatio, logRatioLow) <= PAIR_ROOM, `x ${x}, ν ${df}: ${hi} + ${lo} against ${logRatio} + ${logRatioLow}`);
    });
  });

  it("carries the ratio's low part and its own rounding into ln(1 − x)", () => {
    cases.forEach(({ x, df, logComplement, logComplementLow }) => {
      const ratio = logSquareRatio(Math.abs(x), df);
      const share = logsOfRatioShare(ratio.hi, ratio.lo);
      assert.ok(pairGap(share.logComplement, share.logComplementLow, logComplement, logComplementLow) <= PAIR_ROOM, `x ${x}, ν ${df}`);
    });
  });

  it("forms ln x and ln(1 − x) as before, and no low part where none is given and the sum is exact", () => {
    assert.deepEqual(logsOfRatioShare(-3), { logX: -3 - Math.log1p(Math.exp(-3)), logComplement: -Math.log1p(Math.exp(-3)), logComplementLow: -0 });
    assert.equal(logsOfRatioShare(0).logComplementLow, -0);
    assert.ok(Number.isNaN(logsOfRatioShare(Number.NaN).logComplementLow));
  });
});

interface EdgeCase {
  q: number;
  df: number;
  massAtLargest: number;
}

const isEdgeCase = (value: unknown): value is EdgeCase =>
  isObject(value) && ["q", "df", "massAtLargest"].every((key) => typeof Reflect.get(value, key) === "number");

describe("the t quantile's root at the largest double (fixtures/student-quantile-edge-reference.json)", () => {
  const edges = referenceCases("student-quantile-edge-reference.json", isEdgeCase);

  it("reads the mass there as the rounded mpmath value", () => {
    edges.forEach(({ df, massAtLargest }) => assert.equal(studentCentralMass(Number.MAX_VALUE, df), massAtLargest));
  });

  it("answers a finite root where the mass there reaches ½ − q, through both searches and DIST, and none just past it", () => {
    edges.forEach(({ q, df, massAtLargest }) => {
      assert.ok(massAtLargest >= HALF - q);
      assert.ok(Number.isFinite(studentQuantile(q, df)) && Number.isFinite(studentTwoTailQuantile(2 * q, df)), `q ${q}, ν ${df}`);
      const [answer] = valuesOf([`=DIST("t",A1,{${df},0,1},"ppf")`], [[q]]);
      assert.ok(typeof answer === "number" && Number.isFinite(answer), `DIST ppf at ${q}: ${String(answer)}`);
      const past = nextAfter(q, 0);
      assert.ok(massAtLargest < HALF - past);
      assert.ok(Number.isNaN(studentQuantile(past, df)), `q ${past}, ν ${df}`);
    });
  });
});
