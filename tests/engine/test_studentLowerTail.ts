// Student's t CDF at a tiny ν, where P(T ≤ x) for x > 0 was 1 − P(T > x): a tail near ½ that holds only absolute
// digits, rounded a second time (#165). Checked against mpmath (tests/tools/generate_student_lower_tail_reference.py)
// on both sides of x = 0, through the issue's DIST and KS.1SAMP examples, and against the route rule itself.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valuesOf } from "./formulaColumns.ts";
import { referenceCases } from "./referenceFixture.ts";
import { studentCdf } from "../../src/engine/functions/distribution-math.ts";
import { CENTRAL_MASS_DF_BELOW, isCentralMassRoute } from "../../src/engine/functions/student-lower-tail-route-math.ts";

// Above ½ the answer is ½ + a mass far smaller than ½, so the sum rounds once and lands within a unit.
const MASS_SIDE_UNITS = 1;
// Below ½ it is the upper tail's incomplete beta as before, which keeps only absolute digits near ½.
const TAIL_SIDE_UNITS = 64;
const MANTISSA_BITS = 52;
const KS_SAMPLE_SIZE = 10;

interface CdfCase {
  x: number;
  df: number;
  cdf: number;
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const isCdfCase = (value: unknown): value is CdfCase => isObject(value) && ["x", "df", "cdf"].every((key) => typeof Reflect.get(value, key) === "number");
const cases = referenceCases("student-lower-tail-reference.json", isCdfCase);
const [example] = cases;

const unitOf = (value: number): number => 2 ** (Math.floor(Math.log2(Math.abs(value))) - MANTISSA_BITS);
const unitsApart = (answer: number, expected: number): number => Math.abs(answer - expected) / unitOf(expected);

describe("Student's t CDF at a tiny ν (#165)", () => {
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
  it("takes the mass for a central tail below the ν switch", () => {
    assert.equal(isCentralMassRoute(0.5, 1e-13), true);
    assert.equal(isCentralMassRoute(0.25, Math.max(Number.MIN_VALUE, 1e-300)), true);
    assert.equal(isCentralMassRoute(0.4, CENTRAL_MASS_DF_BELOW * (1 - Number.EPSILON)), true);
  });

  it("keeps 1 − tail from the switch up, and for a tail below ¼", () => {
    assert.equal(isCentralMassRoute(0.5, CENTRAL_MASS_DF_BELOW), false);
    assert.equal(isCentralMassRoute(0.5, 1), false);
    assert.equal(isCentralMassRoute(0.25 * (1 - Number.EPSILON), 1e-13), false);
    assert.equal(isCentralMassRoute(0, 1e-13), false);
  });

  it("keeps 1 − tail for a NaN or infinite input, so an error answer stays one", () => {
    assert.equal(isCentralMassRoute(Number.NaN, 1e-13), false);
    assert.equal(isCentralMassRoute(0.5, Number.NaN), false);
    assert.equal(isCentralMassRoute(0.5, Number.POSITIVE_INFINITY), false);
    assert.equal(isCentralMassRoute(Number.POSITIVE_INFINITY, 1e-13), false);
  });
});
