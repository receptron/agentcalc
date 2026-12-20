// Student's t CDF at a small ν, where P(T ≤ x) for x > 0 was 1 − P(T > x): a tail near ½ that holds only absolute
// digits, rounded a second time (#165, #351). Checked against mpmath (tests/tools/generate_student_lower_tail_reference.py)
// on both sides of x = 0, through the issues' DIST and KS.1SAMP examples, against the route rule itself, and through
// ln(x²/ν) and ln(1 − x), whose low parts the mass reads past its turn.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valuesOf } from "./formulaColumns.ts";
import { referenceCases } from "./referenceFixture.ts";
import { studentCdf, studentUpperTail } from "../../src/engine/functions/distribution-math.ts";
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
// #347's bound, below which the mass was already taken.
const EARLIER_BOUND = 1e-4;
// The pairs keep ln 2 times the exponent far past a double; the mantissas' logs, below 1, each add an ulp of their own.
const PAIR_ROOM = 2 * Number.EPSILON;
// Codex's pair across the old ¼ switch, at a ν above the bound: the CDF stepped down there.
const STEP_PAIR = { lower: 2.7004117814072315e304, upper: 2.700411781407232e304, df: 0.000983 };
const ADJACENT_PAIRS = 64;

interface CdfCase {
  x: number;
  df: number;
  cdf: number;
  logRatio: number[];
  logComplement: number[];
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const isPair = (value: unknown): boolean => Array.isArray(value) && value.length === 2 && value.every((part) => typeof part === "number");
const isCdfCase = (value: unknown): value is CdfCase =>
  isObject(value) &&
  ["x", "df", "cdf"].every((key) => typeof Reflect.get(value, key) === "number") &&
  ["logRatio", "logComplement"].every((key) => isPair(Reflect.get(value, key)));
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

  it("sits above the earlier bound, so the ν #351 names take the mass", () => {
    assert.ok(CENTRAL_MASS_DF_BELOW > EARLIER_BOUND);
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
  const pairGap = (hi: number, lo: number, [expectedHi = Number.NaN, expectedLo = Number.NaN]: number[]): number =>
    Math.abs(hi - expectedHi + (lo - expectedLo));

  it("keeps ln(x²/ν) to within a few ulps of 1, not of its own size, with the plain double as its high part", () => {
    cases.forEach(({ x, df, logRatio }) => {
      const { hi, lo } = logSquareRatio(Math.abs(x), df);
      assert.equal(hi, 2 * Math.log(Math.abs(x)) - Math.log(df));
      assert.ok(pairGap(hi, lo, logRatio) <= PAIR_ROOM, `x ${x}, ν ${df}: ${hi} + ${lo} against ${logRatio.join(" + ")}`);
    });
  });

  it("carries the ratio's low part and its own rounding into ln(1 − x)", () => {
    cases.forEach(({ x, df, logComplement }) => {
      const ratio = logSquareRatio(Math.abs(x), df);
      const share = logsOfRatioShare(ratio.hi, ratio.lo);
      assert.ok(pairGap(share.logComplement, share.logComplementLow, logComplement) <= PAIR_ROOM, `x ${x}, ν ${df}`);
    });
  });

  it("forms ln x and ln(1 − x) as before, and no low part where none is given and the sum is exact", () => {
    assert.deepEqual(logsOfRatioShare(-3), { logX: -3 - Math.log1p(Math.exp(-3)), logComplement: -Math.log1p(Math.exp(-3)), logComplementLow: -0 });
    assert.equal(logsOfRatioShare(0).logComplementLow, -0);
    assert.ok(Number.isNaN(logsOfRatioShare(Number.NaN).logComplementLow));
  });
});
