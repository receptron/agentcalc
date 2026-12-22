// The multivariate normal and t distribution functions behind MVNORM.DIST and MVT.DIST with cumulative TRUE:
// the bivariate forms, the integrand's quantiles and the lattice, each against an identity that does not go
// through them. tests/engine/test_multivariateCdfReference.ts compares generated cases with scipy and mpmath.
//
// The identities: P(X ≤ 0, Y ≤ 0) = ¼ + asin(r)/2π and, for three variables, ⅛ + Σ asin(rᵢⱼ)/4π, for the normal
// and for any t (an orthant's chance of an elliptical law depends on the correlations alone); a diagonal
// covariance makes the normal's answer the product of its margins; P(X ≤ h, Y ≤ k) + P(X ≤ h, Y ≤ −k) at −r is X's margin.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bivariateNormalCdf } from "../../src/engine/functions/bivariate-normal-math.ts";
import { bivariateStudentCdf } from "../../src/engine/functions/bivariate-student-math.ts";
import { normalCdf, normalQuantile, studentCdf, studentQuantile } from "../../src/engine/functions/distribution-math.ts";
import { integrandNormalQuantile, integrandStudentQuantile } from "../../src/engine/functions/integrand-quantile-math.ts";
import { CDF_DIMENSION_CAP, normalCdfs, studentCdfs } from "../../src/engine/functions/multivariate-cdf-math.ts";
import { LATTICE_TOLERANCE, latticeMean } from "../../src/engine/functions/rank-one-lattice-math.ts";
import { NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";

const EXACT = 1e-14;
const near = (actual: number, expected: number, tolerance: number, label: string): void =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} vs ${expected}`);

const orthant = (r: number): number => 0.25 + Math.asin(r) / (2 * Math.PI);
// Correlations across every band of Genz's bivariate normal: six, twelve and twenty points, and the expansion.
const CORRELATIONS = [-0.999, -0.95, -0.8, -0.5, -0.1, 0.1, 0.5, 0.8, 0.95, 0.999];
const WHOLE_DFS = [1, 2, 3, 4, 7, 30];
const OTHER_DFS = [0.001, 0.01, 0.5, 1.1, 2.5, 7.5];
const FAR = 40;

describe("the bivariate normal distribution function", () => {
  it("meets the orthant identity in every band", () => CORRELATIONS.forEach((r) => near(bivariateNormalCdf(0, 0, r), orthant(r), EXACT, `r=${r}`)));
  it("is the product of its margins at r = 0, symmetric in its bounds, and its margin far above", () => {
    near(bivariateNormalCdf(0.3, -1.2, 0), normalCdf(0.3) * normalCdf(-1.2), EXACT, "product");
    CORRELATIONS.forEach((r) => {
      near(bivariateNormalCdf(0.7, -0.4, r), bivariateNormalCdf(-0.4, 0.7, r), EXACT, `swap r=${r}`);
      near(bivariateNormalCdf(FAR, -0.4, r), normalCdf(-0.4), EXACT, `margin r=${r}`);
    });
  });
  it("adds up to the margin over Y's two sides: P(X ≤ h, Y > k) is the form at (h, −k, −r)", () =>
    CORRELATIONS.forEach((r) => near(bivariateNormalCdf(0.6, -0.9, r) + bivariateNormalCdf(0.6, 0.9, -r), normalCdf(0.6), EXACT, `r=${r}`)));
});

describe("the bivariate t distribution function", () => {
  it("meets the orthant identity by the series and by quadrature", () =>
    [...WHOLE_DFS, ...OTHER_DFS].forEach((df) => CORRELATIONS.forEach((r) => near(bivariateStudentCdf(0, 0, r, df), orthant(r), 1e-12, `df=${df} r=${r}`))));
  it("adds up to the margin over Y's two sides and is symmetric in its bounds", () =>
    [...WHOLE_DFS, ...OTHER_DFS].forEach((df) => {
      near(bivariateStudentCdf(0.6, -0.9, 0.7, df) + bivariateStudentCdf(0.6, 0.9, -0.7, df), studentCdf(0.6, df), 1e-12, `margin df=${df}`);
      near(bivariateStudentCdf(0.7, -1.4, -0.3, df), bivariateStudentCdf(-1.4, 0.7, -0.3, df), 1e-12, `swap df=${df}`);
    }));
  it("agrees between the series and the quadrature on either side of a whole ν", () =>
    [3, 8].forEach((df) => {
      const whole = bivariateStudentCdf(0.8, -0.5, 0.4, df);
      [df - 1e-9, df + 1e-9].forEach((beside) => near(bivariateStudentCdf(0.8, -0.5, 0.4, beside), whole, 1e-9, `df=${beside}`));
    }));
});

describe("the integrand's quantiles", () => {
  const shares = [1e-300, 1e-30, 1e-8, 0.001, 0.138, 0.2, 0.5, 0.8, 0.999, 1 - 1e-10];
  it("match NORM.S.INV's", () =>
    shares.forEach((p) => near(integrandNormalQuantile(p), normalQuantile(p), 1e-12 * Math.max(1, Math.abs(normalQuantile(p))), `p=${p}`)));
  it("stay finite where a heavy tail puts T.INV's root past the largest double", () =>
    [1e-300, 2e-5, 1e-3].forEach((p) => assert.ok(Number.isFinite(integrandStudentQuantile(p, 0.01)), `p=${p}`)));
  it("match T.INV's for ν below, at and above Hill's range", () =>
    [0.5, 1, 1.1, 1.5, 2, 2.5, 4, 30, 1e5].forEach((df) =>
      shares
        .filter((p) => Number.isFinite(studentQuantile(p, df)))
        .forEach((p) => near(integrandStudentQuantile(p, df), studentQuantile(p, df), 1e-8 * Math.max(1, Math.abs(studentQuantile(p, df))), `df=${df} p=${p}`)),
    ));
});

describe("the lattice", () => {
  // Each variable's weight falls, as a Genz integrand's does once its variables are ordered.
  const product = (w: readonly number[]): number => w.reduce((total, value, j) => total * (1 + (value - 0.5) / (j + 1) ** 2), 1);
  it("finds a known mean within its tolerance", () =>
    [1, 3, 8].forEach((dimension) => near(latticeMean(product, dimension), 1, LATTICE_TOLERANCE, `d=${dimension}`)));
  it("answers the same every time", () =>
    assert.equal(
      latticeMean((w) => Math.exp(-(w[0] ?? 0) * (w[1] ?? 0)), 2),
      latticeMean((w) => Math.exp(-(w[0] ?? 0) * (w[1] ?? 0)), 2),
    ));
});

const CORRELATED_THREE = [
  [1, 0.5, 0.3],
  [0.5, 1, -0.2],
  [0.3, -0.2, 1],
];
const trivariateOrthant = 0.125 + (Math.asin(0.5) + Math.asin(0.3) + Math.asin(-0.2)) / (4 * Math.PI);

describe("the distribution functions of three or more variables", () => {
  it("meet the orthant identity, normal and t", () => {
    const [normal] = asNumbers(normalCdfs([[0, 0, 0]], [0, 0, 0], CORRELATED_THREE));
    near(normal ?? Number.NaN, trivariateOrthant, LATTICE_TOLERANCE, "normal");
    [1, 4.5, 30].forEach((df) => {
      const [student] = asNumbers(studentCdfs([[1, 2, 3]], [1, 2, 3], CORRELATED_THREE, df));
      near(student ?? Number.NaN, trivariateOrthant, LATTICE_TOLERANCE, `df=${df}`);
    });
  });
  it("are the product of the margins for a diagonal normal", () => {
    const point = [0.4, -0.3, 1.2, 0.1];
    const scales = [1, 4, 0.25, 2];
    const covariance = scales.map((scale, i) => scales.map((_, j) => (i === j ? scale : 0)));
    const expected = point.reduce((total, x, i) => total * normalCdf(x / Math.sqrt(scales[i] ?? 1)), 1);
    near(asNumbers(normalCdfs([point], [0, 0, 0, 0], covariance))[0] ?? Number.NaN, expected, LATTICE_TOLERANCE, "product");
  });
});

describe("the distribution functions' refusals", () => {
  const notDefinite = [
    [1, 2],
    [2, 1],
  ];
  const notSymmetric = [
    [1, 0.5],
    [0.4, 1],
  ];
  const identity = (size: number): number[][] => Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_, j) => (i === j ? 1 : 0)));
  it("refuses as the density does", () => {
    assert.equal(normalCdfs([[0, 0]], [0, 0], notDefinite), NUM_ERROR);
    assert.equal(normalCdfs([[0, 0]], [0, 0], notSymmetric), VALUE_ERROR);
    assert.equal(studentCdfs([[0, 0]], [0, 0], notDefinite, 3), NUM_ERROR);
    assert.equal(
      studentCdfs(
        [[0, 0]],
        [0, 0],
        [
          [1, 0],
          [0, 1],
        ],
        0,
      ),
      NUM_ERROR,
    );
  });
  it("answers 20 variables and refuses 21", () => {
    const zeros = (size: number): number[] => Array.from({ length: size }, () => 0);
    assert.equal(CDF_DIMENSION_CAP, 20);
    // Every point's integrand is exactly 2⁻²⁰ here, and so is every shift's mean.
    assert.deepEqual(normalCdfs([zeros(20)], zeros(20), identity(20)), [0.5 ** 20]);
    assert.equal(normalCdfs([zeros(21)], zeros(21), identity(21)), NUM_ERROR);
    assert.equal(studentCdfs([zeros(21)], zeros(21), identity(21), 3), NUM_ERROR);
  });
  it("reads a covariance within the symmetry tolerance as the density does, each entry and its mirror averaged", () => {
    const lopsided = [
      [1, 0, 0],
      [0, 1e-9, 1e-10],
      [0, 0, 1e-9],
    ];
    const averaged = [
      [1, 0, 0],
      [0, 1e-9, 5e-11],
      [0, 5e-11, 1e-9],
    ];
    assert.deepEqual(normalCdfs([[0, 0, 0]], [0, 0, 0], lopsided), normalCdfs([[0, 0, 0]], [0, 0, 0], averaged));
    assert.deepEqual(studentCdfs([[0, 0, 0]], [0, 0, 0], lopsided, 3), studentCdfs([[0, 0, 0]], [0, 0, 0], averaged, 3));
  });
});

function asNumbers(value: number[] | SpreadsheetError): number[] {
  assert.ok(Array.isArray(value), String(value));
  return value;
}
