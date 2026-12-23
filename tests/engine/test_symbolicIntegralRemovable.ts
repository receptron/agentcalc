// INTEG.TEXT of a body whose exact ratio cancels a point where the body is an error (a removable singularity): the
// text must be an error there too, so such a reading is declined, and a sum keeps a part that is 0 wherever it has a value.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { baseSeed, integralOf, valueAt } from "./symbolicIntegralChecks.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const isNumberAt = (text: string, x: number): boolean => typeof valueAt(text, x) === "number";

/** The text answers a number exactly where the body does, at each point. */
function sameDefinedness(body: string, text: string, points: readonly number[]): void {
  points.forEach((x) => assert.equal(isNumberAt(text, x), isNumberAt(body, x), `${body} → ${text} at ${x}`));
}

// Far above the moments these readings take, far below the exact remainders of dense polynomials at these degrees.
const BOUNDED_WORK_MS = 5000;
const READER_DEGREE = 60;
const RULE_DEGREE = 30;
const DISTINCT_ARGUMENTS = 96;
// Partial fractions are worked for at most this many distinct ratios in one integral.
const MAX_FRACTION_RATIOS = 16;
// Far above declining a ratio whose slots are spent, far below the seconds its partial fractions take.
const SLOTS_SPENT_MS = 1000;
// The restriction keeps at most this many distinct divisors and bases; one more declines the part.
const MAX_RESTRICTION_COUNT = 30;

/** A polynomial of `degree` with coefficients near 10^13, drawn from `phase`, with a constant 1 unless `zeroAt0`. */
const densePolynomial = (degree: number, phase: number, zeroAt0 = false): string =>
  [...(zeroAt0 ? [] : ["1"]), ...Array.from({ length: degree }, (_, k) => `${String(Math.floor(1e13 * (1.2 + Math.sin(k + phase))))}*x^${String(k + 1)}`)].join(
    "+",
  );

function answersWithinBound(body: string, expected: string, bound_ms = BOUNDED_WORK_MS): void {
  const started_ms = performance.now();
  assert.equal(integralOf(body), expected);
  assert.ok(performance.now() - started_ms < bound_ms, body.slice(0, 40));
}

describe("INTEG.TEXT at a removable singularity of the body", () => {
  it("declines a reading that cancels a divisor's zero or reads a zero power as 1", () => {
    [
      ["x/x", "x^2/x", "x/x*x", "(x/x)^3", "x*x^-1", "(x^2-1)/(x-1)"],
      ["1/(1/x)", "(1/x)^-1", "POWER(1/x,-1)", "(x^2+1)/(x^2+1)", "(x^2-2)/(x^2-2)"],
      ["x^0", "POWER(x,0)", "(x+1)^0", "x^(x^0)", "x^0*EXP(x)", "(x^0+x)*EXP(x)", "(x^0+x)*LN(x+1)"],
      ["(x^0+x)*SQRT(x+1)", "SIN(x+x^0)*COS(x)", "x*x^0*EXP(x^2)", "x*EXP(x^2+x^0)"],
      ["x/(x^2)^0", "x/(x^2)^(-1)", "x/POWER(x^2,-61)", "x*POWER(x,-1)"],
      // A sum whose terms cancel the divisor: term by term the small terms would be lost and the divisor written again.
      ["1/x+x-1/x", "1/(x+1-1)+x-1/(x+1-1)", "1/(x+0.1+0.2-0.3)+x-1/(x+0.1+0.2-0.3)", "0/x+(1/x+x-1/x)", "0/x+1/(x+1)+(x-1/(x+1))"],
      // Exactly (x − 1)² + 1E-14, with no real zero, but the engine computes 0 at 1.
      ["((x-1)^2+1000*x+1E-14-1000*x)/((x-1)^2+1000*x+1E-14-1000*x)"],
    ]
      .flat()
      .forEach((body) => assert.equal(integralOf(body), "#N/A", body));
  });

  it("integrates a sum with such a part term by term, the part as itself", () => {
    [
      ["0/x+x", "0/x + 1/2*x^2", [0, 1]],
      ["1+0/x+x", "x + 0/x + 1/2*x^2", [0, 1]],
      ["1/x-1/x+x", "1/x - 1/x + 1/2*x^2", [0, 1]],
      ["(1/x+1/x)-(1/x+1/x)+x", "1/x + 1/x - (1/x + 1/x) + 1/2*x^2", [0, 1]],
      ["2*x/(x+1)-2*x/(x+1)+x", "2*x/(x + 1) - 2*x/(x + 1) + 1/2*x^2", [-1, 0]],
      ["0/x+1/(x+1)", "0/x + LN(ABS(x + 1))", [-1, 0, 1]],
      ["0/x+1/(x+1)+1/(x+1)", "0/x + LN(ABS(x + 1)) + LN(ABS(x + 1))", [-1, 0, 1]],
    ].forEach(([body, expected, points]) => {
      assert.equal(integralOf(String(body)), expected, String(body));
      sameDefinedness(String(body), String(expected), [points].flat().map(Number));
    });
  });

  it("still integrates a ratio whose reduced divisor keeps every such point, and #246's zero parts", () => {
    [
      ["x/x^2", "LN(ABS(x))"],
      ["x*x^-2", "LN(ABS(x))"],
      ["(x/x)/x", "LN(ABS(x))"],
      ["x^0/x", "LN(ABS(x))"],
      ["(x+1)/(x+1)^2", "LN(ABS(x + 1))"],
      ["1/(x*(x+1))", "LN(ABS(x)) - LN(ABS(x + 1))"],
      ["x/(x^2+1)", "1/2*LN(x^2 + 1)"],
      ["x*EXP(x^2)", "1/2*EXP(x^2)"],
      ["x/(x^2)^(-1/2)", "1/3*(x^2/(x^2)^(-1/2))"],
      ["2^0*x", "1/2*x^2"],
      ["(0*x+2)^0*x", "1/2*x^2"],
      ["0/x", "0/x"],
      ["(x-x)/x", "(x - x)/x"],
      ["0/(1/x)", "0/(1/x)"],
      ["0*x^0", "0*x^0"],
      ["0*POWER(x,0)", "0*POWER(x, 0)"],
    ].forEach(([body = "", expected = ""]) => {
      assert.equal(integralOf(body), expected, body);
      sameDefinedness(body, expected, [-1, 0, 1]);
    });
  });
});

const ROOTS = [-2, -1, 0, 1, 2, 3];
// Moves the top's root below every one of ROOTS, so only the shared factor cancels.
const TOP_SHIFT = 7;
const TRIALS = 24;
const linear = (root: number): string => (root === 0 ? "x" : `(x${root > 0 ? "-" : "+"}${Math.abs(root)})`);

/** A ratio of linear factors, the top's roots drawn apart from the divisor's, optionally times one shared factor over itself. */
function ratioBody(random: Random, shared: number | null): { body: string; roots: number[] } {
  const [top, bottom] = [pick(random, ROOTS), pick(random, ROOTS)];
  const cancelled = shared === null ? "" : `*${linear(shared)}`;
  const body = `(${linear(top)}+${TOP_SHIFT})${cancelled}/(${linear(bottom)}${cancelled})`;
  return { body, roots: [top, bottom, shared ?? bottom] };
}

describe(`generated ratios with a cancelled factor (seed ${baseSeed}; rerun with INTEG_SEED=${baseSeed})`, () => {
  it("answers no text with a value where the body is an error, and still integrates a ratio with nothing cancelled", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const { body, roots } = ratioBody(random, pick(random, ROOTS));
      const text = String(integralOf(body));
      if (text !== "#N/A") sameDefinedness(body, text, roots);
      const plain = ratioBody(random, null);
      const plainText = String(integralOf(plain.body));
      assert.notEqual(plainText, "#N/A", plain.body);
      sameDefinedness(plain.body, plainText, plain.roots);
    });
  });
});

describe("INTEG.TEXT of a divisor or sum past the degree a rule integrates whole", () => {
  it("bounds the work of checking a divisor's zeros, past and within the degree a rule integrates", () => {
    const divisor = `(${densePolynomial(RULE_DEGREE, 1)})`;
    answersWithinBound(`1/(${densePolynomial(READER_DEGREE, 0)})`, "#N/A");
    answersWithinBound(`EXP((${densePolynomial(READER_DEGREE, 0)})/${divisor})+EXP((${densePolynomial(READER_DEGREE, 2)})/${divisor})`, "#N/A");
    const sharing = `(${densePolynomial(RULE_DEGREE, 1, true)})`;
    const [top, other] = [densePolynomial(READER_DEGREE, 0, true), densePolynomial(READER_DEGREE, 2, true)];
    answersWithinBound(`EXP((${top})/${sharing})+EXP((${other})/${sharing})`, "#N/A");
    const distinct = (i: number): string => `EXP(((x+1)^30*x^30+${String(i)}*x)/((x+2)^29*x+12345678912345*x^30))`;
    answersWithinBound(Array.from({ length: DISTINCT_ARGUMENTS }, (_, i) => distinct(i + 1)).join("+"), "#N/A");
    answersWithinBound(Array.from({ length: DISTINCT_ARGUMENTS }, (_, i) => distinct(i + 1).slice("EXP(".length, -1)).join("+EXP(x)+"), "#N/A");
    const costly = "((x+1)^30*x^30+1)/((x+2)^29*x+12345678912345*x^30)";
    const declinedPrefix = Array.from({ length: MAX_FRACTION_RATIOS }, (_, i) => `(x+${String(i)})/(x+${String(i)})`);
    const keptPrefix = Array.from({ length: MAX_FRACTION_RATIOS }, (_, i) => `(0/(x+${String(i)})+x)`);
    answersWithinBound([...declinedPrefix, costly].join("+EXP(x)+"), "#N/A", SLOTS_SPENT_MS);
    answersWithinBound([...keptPrefix, costly].join("+EXP(x)+"), "#N/A", SLOTS_SPENT_MS);
    const productPrefix = Array.from({ length: MAX_FRACTION_RATIOS }, (_, i) => `(x+${String(i)})*PI()*(1/(x+${String(i)}))`);
    answersWithinBound([...productPrefix, costly].join("+EXP(x)+"), "#N/A", SLOTS_SPENT_MS);
  });

  it("declines a part holding more distinct divisors or bases than the restriction keeps", () => {
    const zeroPowers = (count: number): string =>
      Array.from({ length: count }, (_, i) => `(x^${String(1 + (i % 6))}*(x+1)^${String(1 + Math.floor(i / 6))})^0`).join("*");
    assert.equal(integralOf(`${zeroPowers(MAX_RESTRICTION_COUNT)}/(x*(x+1))`), "LN(ABS(x)) - LN(ABS(x + 1))");
    assert.equal(integralOf(`${zeroPowers(MAX_RESTRICTION_COUNT + 1)}/(x*(x+1))`), "#N/A");
  });

  it("declines a wide sum whose terms cancel a divisor between them", () => {
    ["1/x^16+x-1/x^16", "1/x^31+x-1/x^31"].forEach((body) => assert.equal(integralOf(body), "#N/A", body));
  });

  it("integrates term by term a sum whose terms share no divisor or keep the shared one, past the degree a rule integrates whole", () => {
    [
      ["0/x^31+x", "0/x^31 + 1/2*x^2"],
      ["x^-31+x", "-(1/30)*x^-30 + 1/2*x^2"],
      ["0/x^30+1/(x+1)", "0/x^30 + LN(ABS(x + 1))"],
      ["1/x^16+1/(x+1)^16", "-(1/15*x^-15) - 1/15*(x + 1)^-15"],
      ["0/x^31+1/x", "0/x^31 + LN(ABS(x))"],
      ["1/x^16+1/x^17", "-(1/15*x^-15) - 1/16*x^-16"],
      ["1/x+1/x^30", "LN(ABS(x)) - 1/29*x^-29"],
      ["x^-31+x^-31", "-(1/30)*x^-30 + -(1/30)*x^-30"],
      // A leading coefficient the coprimality prime divides, so the exact remainders settle it.
      ["1/(67108859*x^16)+1/(x+1)^16", "-(1/1006632885*x^-15) - 1/15*(x + 1)^-15"],
    ].forEach(([body, expected]) => assert.equal(integralOf(body), expected, body));
  });
});
