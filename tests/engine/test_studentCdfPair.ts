// Student's t CDF P(T ≤ x), x > 0, from ν = 0.03 up to the large-ν approximation, where 1 − P(T > x) kept the
// incomplete beta's own error, tens of units (#351). Checked against mpmath (tests/tools/generate_student_cdf_pair_reference.py),
// through DIST, for its route, its monotonicity in x and its abnormal inputs; and ln Γ(a + ½) − ln Γ(a) as a pair.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { valuesOf } from "./formulaColumns.ts";
import { referenceCases } from "./referenceFixture.ts";
import { studentCdf, studentCdfFromBeta, studentUpperTail } from "../../src/engine/functions/distribution-math.ts";
import { bivariateStudentCdf } from "../../src/engine/functions/bivariate-student-math.ts";
import { nextAfter } from "../../src/engine/functions/double-double-math.ts";
import { studentCdfs } from "../../src/engine/functions/multivariate-cdf-math.ts";
import { logsOfRatioShare } from "../../src/engine/functions/ratio-share-math.ts";
import { regularizedBetaFromLogs } from "../../src/engine/functions/special-functions.ts";
import { halfRiseLogGamma, studentCdfAboveMedian } from "../../src/engine/functions/student-cdf-pair-math.ts";
import { LARGE_DF, studentCentralMass } from "../../src/engine/functions/student-central-mass-math.ts";
import { CENTRAL_MASS_DF_BELOW } from "../../src/engine/functions/student-lower-tail-route-math.ts";

const MANTISSA_BITS = 52;
// The answer is summed as a pair and rounded once, so it lands within a unit of the rounded value.
const CDF_UNITS = 1;
// The series is summed as pairs from a z where the first term it leaves out is past a pair's digits, so the gap is a
// few pair roundings; the polish of a tiny ν's quantile divides it by a rate as small as ν.
const HALF_RISE_ROOM = 2 ** -98;
const HALF = 0.5;
const ISSUE_EXAMPLES = 4;
const SWEEP_DFS = [CENTRAL_MASS_DF_BELOW, 0.3, 1, 7.5, 120, 4.4e4, nextAfter(LARGE_DF, 0)];
const SWEEP_STEPS = 400;
const SWEEP_LOG_SPAN = 12;
const NEIGHBOURS = 16;
const BELOW_ONE = nextAfter(1, 0);
const LARGE_DF_BOUND = 1e8;
// main's answers, which the integrands keep bit for bit: the pair route's CDF moves each in its last digits.
const BIVARIATE_PIN = { h: 1, k: 0.7, r: 0.5, df: 2.5, cdf: 0.6410831662261165 };
const LATTICE_PIN = {
  point: [3, 3, 3],
  shape: [
    [1, 0.3, 0.2],
    [0.3, 1, 0.1],
    [0.2, 0.1, 1],
  ],
  df: 10,
  cdf: 0.981359242534562,
};
// Where each route's answer differs from its neighbour's in the last digits, so a moved bound shows.
const ROUTE_XS = [0.15, 1, 2];
// The incomplete beta's own error, which the integrand keeps for its speed.
const INTEGRAND_UNITS = 64;
const SCALE = 4;
// Far out at a large ν: the tail is far below the last digit of 1.
const FAR_OUT = { x: 40, df: 1e4 };

interface CdfCase {
  x: number;
  df: number;
  cdf: number;
}

interface HalfRiseCase {
  a: number;
  hi: number;
  lo: number;
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const hasNumbers = (value: unknown, keys: string[]): value is object => isObject(value) && keys.every((key) => typeof Reflect.get(value, key) === "number");
const isCdfCase = (value: unknown): value is CdfCase => hasNumbers(value, ["x", "df", "cdf"]);
const cases = referenceCases("student-cdf-pair-reference.json", isCdfCase);

const readFixture = (): string => readFileSync(new URL("./fixtures/student-cdf-pair-reference.json", import.meta.url), "utf8");

function halfRiseCases(): HalfRiseCase[] {
  const parsed: unknown = JSON.parse(readFixture());
  const rows: unknown = isObject(parsed) ? Reflect.get(parsed, "halfRise") : undefined;
  const isCase = (value: unknown): value is HalfRiseCase => hasNumbers(value, ["a", "hi", "lo"]);
  assert.ok(Array.isArray(rows) && rows.length > 0 && rows.every(isCase));
  return rows.filter(isCase);
}

// A CDF of 1 is the top of [½, 1), whose doubles are a half-unit of 1 apart.
const unitOf = (value: number): number => 2 ** (Math.floor(Math.log2(Math.min(Math.abs(value), BELOW_ONE))) - MANTISSA_BITS);
const unitsApart = (answer: number, expected: number): number => Math.abs(answer - expected) / unitOf(expected);

describe("Student's t CDF above ½ at an ordinary ν (#351)", () => {
  it("answers the issue's examples as the rounded value, through DIST's CDF and its SF at −x", () => {
    cases.slice(0, ISSUE_EXAMPLES).forEach(({ x, df, cdf }) => {
      assert.deepEqual(valuesOf(['=DIST("t",A1,B1:D1,"cdf")', '=DIST("t",-A1,B1:D1,"sf")'], [[x], [df], [0], [1]]), [cdf, cdf]);
    });
  });

  it("is within a unit of mpmath at generated x and ν", () => {
    cases.forEach(({ x, df, cdf }) => {
      const answer = studentCdf(x, df);
      assert.ok(answer >= HALF && answer <= 1, `x ${x}, ν ${df}: ${answer}`);
      assert.ok(unitsApart(answer, cdf) <= CDF_UNITS, `x ${x}, ν ${df}: ${answer} against ${cdf}`);
    });
  });

  it("never steps down as x rises, across x and between each of the next doubles", () => {
    SWEEP_DFS.forEach((df) => {
      const grid = Array.from({ length: SWEEP_STEPS }, (_, k) => Math.max(1, Math.sqrt(df)) * Math.exp(SWEEP_LOG_SPAN * (k / SWEEP_STEPS - HALF)));
      grid.reduce((previous, x) => {
        const answer = studentCdf(x, df);
        assert.ok(answer >= previous, `ν ${df}, x ${x}`);
        Array.from({ length: NEIGHBOURS }).reduce<number>((t) => {
          const up = nextAfter(t, Number.POSITIVE_INFINITY);
          assert.ok(studentCdf(up, df) >= studentCdf(t, df), `ν ${df}, x ${t} and the next double`);
          return up;
        }, x);
        return answer;
      }, HALF);
    });
  });
});

describe("the CDF's route by ν", () => {
  it("takes the pair route from the central mass's bound up to LARGE_DF, and the central mass below it", () => {
    const below = nextAfter(CENTRAL_MASS_DF_BELOW, 0);
    ROUTE_XS.forEach((x) => {
      [CENTRAL_MASS_DF_BELOW, 1, nextAfter(LARGE_DF, 0)].forEach((df) => assert.equal(studentCdf(x, df), studentCdfAboveMedian(x, df), `x ${x}, ν ${df}`));
      assert.equal(studentCdf(x, below), HALF + studentCentralMass(x, below), `x ${x}`);
      assert.equal(studentCdf(x, LARGE_DF), studentCdfFromBeta(x, LARGE_DF), `x ${x}`);
    });
  });

  it("switches at the measured bounds", () => {
    assert.equal(LARGE_DF, LARGE_DF_BOUND);
  });

  it("keeps the bivariate t's quadrature and MVT.DIST's lattice on the incomplete beta's CDF, main's answers", () => {
    const { h, k, r, df, cdf } = BIVARIATE_PIN;
    assert.equal(bivariateStudentCdf(h, k, r, df), cdf);
    const { point, shape, df: latticeDf, cdf: latticeCdf } = LATTICE_PIN;
    assert.deepEqual(studentCdfs([point], [0, 0, 0], shape, latticeDf), [latticeCdf]);
  });

  it("leaves an integrand's CDF on the incomplete beta, the pair route's answer within a few units of it", () => {
    ROUTE_XS.forEach((x) => {
      const { logX, logComplement } = logsOfRatioShare(Math.log(3) - 2 * Math.log(x));
      assert.equal(studentCdfFromBeta(x, 3), 1 - regularizedBetaFromLogs(logX, logComplement, 3 / 2, HALF, HALF));
      assert.ok(unitsApart(studentCdfFromBeta(x, 3), studentCdf(x, 3)) <= INTEGRAND_UNITS, `x ${x}`);
    });
  });

  it("applies the caller's scale to the answer, and leaves the upper tail at x > 0 on its incomplete beta", () => {
    assert.equal(studentUpperTail(-2, 3, SCALE), SCALE * studentCdf(2, 3));
    const { logX, logComplement } = logsOfRatioShare(Math.log(3) - 2 * Math.log(2));
    assert.equal(studentUpperTail(2, 3), regularizedBetaFromLogs(logX, logComplement, 3 / 2, HALF, HALF));
  });
});

describe("studentCdfAboveMedian's edges", () => {
  it("answers 1 where the tail is far below the last digit of 1, and ½ at the smallest x", () => {
    assert.equal(studentCdfAboveMedian(FAR_OUT.x, FAR_OUT.df), 1);
    assert.equal(studentCdfAboveMedian(Number.MIN_VALUE, CENTRAL_MASS_DF_BELOW), HALF);
  });

  it("keeps an error answer: a NaN ν or x is NaN, and an infinite x is 1 by the incomplete beta", () => {
    assert.ok(Number.isNaN(studentCdf(2, Number.NaN)));
    assert.ok(Number.isNaN(studentCdf(Number.NaN, 2)));
    assert.equal(studentCdf(Number.POSITIVE_INFINITY, 2), 1);
  });
});

describe("halfRiseLogGamma", () => {
  it("is ln Γ(a + ½) − ln Γ(a) far past a double's digits, either side of the asymptotic series' start", () => {
    halfRiseCases().forEach(({ a, hi, lo }) => {
      const pair = halfRiseLogGamma(a);
      const gap = Math.abs(pair.hi - hi + (pair.lo - lo));
      assert.ok(gap <= HALF_RISE_ROOM * Math.max(1, Math.abs(hi)), `a ${a}: ${pair.hi} + ${pair.lo} against ${hi} + ${lo}`);
    });
  });
});
