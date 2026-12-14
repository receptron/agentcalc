// AIRY, FRESNEL, SICI, SHICHI, DAWSON, ERFINV, ERFCINV, ERFCX, SPHBESSELJ, SPHBESSELY, HERMITE, LAGUERRE,
// CHEBYSHEVT, CHEBYSHEVU, GEGENBAUER, JACOBIP and GAUSSNODES, which Excel and Google Sheets do not have.
// Checked against scipy.special 1.18.1 over generated grids (fixtures/special-functions-classical-reference.json,
// from tests/tools/generate_special_functions_classical_reference.py), against mpmath's value where scipy itself
// is loose, the domains and errors both ways, and generated arguments against identities each function must
// keep. Generated cases print their seed; rerun one with CLASSICAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { airy } from "../../src/engine/functions/airy-math.ts";
import { fresnel } from "../../src/engine/functions/fresnel-math.ts";
import { shichi, sici } from "../../src/engine/functions/sine-cosine-integral-math.ts";
import { dawson, erfcinv, erfcx, erfinv } from "../../src/engine/functions/error-function-extras-math.ts";
import { erf, erfc } from "../../src/engine/functions/engineering-math.ts";
import { recurrenceStep, sphericalJ, sphericalY } from "../../src/engine/functions/spherical-bessel-math.ts";
import { chebyshevT, chebyshevU, gegenbauer, hermite, jacobi, laguerre } from "../../src/engine/functions/orthogonal-polynomial-math.ts";
import { gaussRule, type GaussFamily } from "../../src/engine/functions/gauss-nodes-math.ts";
import { gammaAccurate } from "../../src/engine/functions/gamma-real-math.ts";
import { legendre } from "../../src/engine/functions/legendre-elliptic-math.ts";
import { ddOf, ddReduceTwoPi } from "../../src/engine/functions/double-double-math.ts";
import { hankelApplies, hankelPair } from "../../src/engine/functions/spherical-bessel-hankel-math.ts";

interface ClassicalCase {
  function: string;
  args: (number | string)[];
  expected: number | string;
  scale?: number;
  source?: string;
}

const isClassicalCase = (value: unknown): value is ClassicalCase =>
  isObject(value) &&
  typeof Reflect.get(value, "function") === "string" &&
  Array.isArray(Reflect.get(value, "args")) &&
  ["number", "string"].includes(typeof Reflect.get(value, "expected"));

interface RuleCase {
  family: string;
  n: number;
  alpha: number;
  nodes: number[];
  weights: number[];
}

const isRuleCase = (value: unknown): value is RuleCase =>
  isObject(value) &&
  typeof Reflect.get(value, "family") === "string" &&
  Array.isArray(Reflect.get(value, "nodes")) &&
  Array.isArray(Reflect.get(value, "weights"));

/** The fixture's Gauss rules, kept beside its cases under "rules". */
function referenceRules(): RuleCase[] {
  const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/special-functions-classical-reference.json", import.meta.url), "utf8"));
  const rules: unknown = isObject(parsed) ? Reflect.get(parsed, "rules") : undefined;
  assert.ok(Array.isArray(rules) && rules.length > 0 && rules.every(isRuleCase), "the fixture holds Gauss rules");
  return rules.filter(isRuleCase);
}

// Error allowed against the reference, relative to the case's scale. A polynomial's three-term recurrence
// rounds once per step, so its allowance grows with the degree (POLYNOMIAL_PER_DEGREE per step).
const TOLERANCE = 2e-15;
const LOOSER: Readonly<Record<string, number>> = { SPHBESSELJ: 2e-14, SPHBESSELY: 2e-14, ERFCINV: 4e-15 };
const POLYNOMIALS = new Set(["HERMITE", "LAGUERRE", "CHEBYSHEVT", "CHEBYSHEVU", "GEGENBAUER", "JACOBIP"]);
const POLYNOMIAL_PER_DEGREE = 2e-15;
const RULE_TOLERANCE = 1e-12;
const COLUMNS = ["A1", "B1", "C1", "D1"];
const IDENTITY_TOLERANCE = 1e-12;
// The Hankel expansion against mpmath, relative to the functions' amplitude 1/x.
const HANKEL_TOLERANCE = 1e-14;
const MOST_NODES = 20;
const LAGUERRE_ALPHAS = [0, 0.5, 2.5];

const near = (actual: number, expected: number, scale = Math.abs(expected)): boolean =>
  Math.abs(actual - expected) <= IDENTITY_TOLERANCE * Math.max(scale, Number.MIN_VALUE);

const formulaFor = (testCase: ClassicalCase): string => `=${testCase.function}(${testCase.args.map((_, index) => COLUMNS[index]).join(",")})`;

function allowance(testCase: ClassicalCase): number {
  const degree = Number(testCase.args[0]);
  if (POLYNOMIALS.has(testCase.function)) return POLYNOMIAL_PER_DEGREE * (degree + 1);
  return LOOSER[testCase.function] ?? TOLERANCE;
}

function closeEnough(testCase: ClassicalCase, actual: CellValue | undefined): boolean {
  if (typeof testCase.expected === "string") return isSpreadsheetErrorValue(actual) ? actual.code === testCase.expected : actual === testCase.expected;
  if (typeof actual !== "number") return false;
  const scale = testCase.scale ?? Math.abs(testCase.expected);
  return Math.abs(actual - testCase.expected) <= allowance(testCase) * Math.max(scale, Number.MIN_VALUE);
}

describe("the classical special functions against scipy.special (and mpmath where scipy is loose)", () => {
  const cases = referenceCases("special-functions-classical-reference.json", isClassicalCase);
  [...new Set(cases.map((testCase) => testCase.function))].forEach((name) => {
    it(`${name} over its grid`, () =>
      cases
        .filter((testCase) => testCase.function === name)
        .forEach((testCase) => {
          const actual = spilledBeside(formulaFor(testCase), [testCase.args])[0]?.[0];
          assert.ok(
            closeEnough(testCase, actual),
            `${name}(${testCase.args.join(", ")}): ${String(actual)} vs ${String(testCase.expected)} (${testCase.source ?? "scipy"})`,
          );
        }));
  });

  it("GAUSSNODES spills each rule's nodes and weights, nodes ascending", () => {
    const rules = referenceRules();
    rules.forEach((rule) => {
      const formula = rule.family === "laguerre" ? `=GAUSSNODES("${rule.family}", ${rule.n}, ${rule.alpha})` : `=GAUSSNODES("${rule.family}", ${rule.n})`;
      const rows = spilledBeside(formula, [[""]]);
      assert.equal(rows.length, rule.n, formula);
      rows.forEach(([node, weight], index) => {
        const [expectedNode = 0, expectedWeight = 0] = [rule.nodes[index], rule.weights[index]];
        const nodeScale = rule.family === "laguerre" ? Math.abs(expectedNode) : Math.max(Math.abs(expectedNode), 1);
        assert.ok(Math.abs(Number(node) - expectedNode) <= RULE_TOLERANCE * nodeScale, `${formula} node ${index}: ${String(node)} vs ${expectedNode}`);
        assert.ok(
          Math.abs(Number(weight) - expectedWeight) <= RULE_TOLERANCE * expectedWeight,
          `${formula} weight ${index}: ${String(weight)} vs ${expectedWeight}`,
        );
      });
    });
  });
});

/** The error code a formula answers (a calculated sheet holds it as its text), or null for a value. */
const errorOf = (formula: string): string | null => {
  const value = formulaValue(formula);
  if (isSpreadsheetErrorValue(value)) return value.code;
  return typeof value === "string" && value.startsWith("#") ? value : null;
};

describe("the classical special functions' domains", () => {
  it("answers #NUM! at a pole and where scipy overflows", () => {
    [
      '=SICI(0, "Ci")',
      '=SHICHI(0, "Chi")',
      "=SPHBESSELY(0, 0)",
      "=SPHBESSELY(3, 0)",
      "=SPHBESSELY(300, 1E-3)",
      '=AIRY(110, "Bi")',
      '=AIRY(110, "Bip")',
    ].forEach((formula) => assert.equal(errorOf(formula), "#NUM!", formula));
    ["=ERFCX(-27)", '=SHICHI(720, "Shi")', "=HERMITE(400, 100)", "=ERFINV(1)", "=ERFINV(-1)", "=ERFCINV(0)", "=ERFCINV(2)"].forEach((formula) =>
      assert.equal(errorOf(formula), "#NUM!", formula),
    );
  });

  it("answers #NUM! outside the real domain and for a degree that is not whole", () => {
    ["=ERFINV(1.5)", "=ERFINV(-1.0001)", "=ERFCINV(-0.1)", "=ERFCINV(2.1)", "=SPHBESSELJ(-1, 2)", "=SPHBESSELJ(1.5, 2)", "=SPHBESSELY(2.5, 2)"].forEach(
      (formula) => assert.equal(errorOf(formula), "#NUM!", formula),
    );
    ["=HERMITE(-1, 0.5)", "=HERMITE(2.5, 0.5)", "=CHEBYSHEVT(-2, 0.5)", "=CHEBYSHEVU(1E7, 0.5)", "=LAGUERRE(3, 0.5, -1)", "=GEGENBAUER(3, -0.5, 0.3)"].forEach(
      (formula) => assert.equal(errorOf(formula), "#NUM!", formula),
    );
    [
      "=JACOBIP(3, -1, 0.5, 0.3)",
      "=JACOBIP(3, 0.5, -1.5, 0.3)",
      '=GAUSSNODES("legendre", 0)',
      '=GAUSSNODES("legendre", 2.5)',
      '=GAUSSNODES("hermite", 1001)',
    ].forEach((formula) => assert.equal(errorOf(formula), "#NUM!", formula));
    assert.equal(errorOf('=GAUSSNODES("laguerre", 3, -1)'), "#NUM!");
  });

  it("answers the known values", () => {
    const known: [string, number][] = [
      ['=AIRY(0, "Ai")', 0.3550280538878172],
      ['=AIRY(0, "Aip")', -0.2588194037928068],
      ['=AIRY(0, "Bi")', 0.6149266274460007],
      ["=FRESNEL(0)", 0],
      ['=SICI(1E6, "Si")', 1.570795390043119],
      ['=SHICHI(0, "Shi")', 0],
      ["=DAWSON(0)", 0],
      ["=ERFINV(0)", 0],
      ["=ERFCINV(1)", 0],
      ["=ERFCX(0)", 1],
      ["=SPHBESSELJ(0, 0)", 1],
      ["=SPHBESSELJ(3, 0)", 0],
      ["=HERMITE(0, 7)", 1],
      ["=HERMITE(3, 0.5)", -5],
      ["=LAGUERRE(2, 1)", -0.5],
      ["=CHEBYSHEVT(5, 1)", 1],
      ["=CHEBYSHEVU(5, 1)", 6],
      ["=GEGENBAUER(3, 0, 0.3)", 0],
      ["=JACOBIP(1, 0.5, 1.5, 0.2)", -0.1],
    ];
    known.forEach(([formula, expected]) =>
      assert.ok(Math.abs(Number(formulaValue(formula)) - expected) <= 1e-15 * Math.max(Math.abs(expected), 1), `${formula}: ${String(formulaValue(formula))}`),
    );
  });
});

describe("the classical special functions at the edges of a double's range", () => {
  const close = (actual: CellValue, expected: number, relative = 1e-12): boolean =>
    typeof actual === "number" && Math.abs(actual - expected) <= relative * Math.abs(expected);

  it("keeps a polynomial whose earlier degrees overflow, and small parameters and arguments", () => {
    assert.equal(formulaValue("=HERMITE(301, 0)"), 0);
    assert.ok(close(formulaValue("=LAGUERRE(500, 1420)"), -1.6808371831991767e305), String(formulaValue("=LAGUERRE(500, 1420)")));
    assert.ok(close(formulaValue("=GEGENBAUER(2, 1, 5E+153)"), 1e308), String(formulaValue("=GEGENBAUER(2, 1, 5E+153)")));
    assert.ok(close(formulaValue("=JACOBIP(2, 0, 0, 5E+153)"), 3.75e307), String(formulaValue("=JACOBIP(2, 0, 0, 5E+153)")));
    assert.equal(formulaValue("=GEGENBAUER(2, 1E-20, 0)"), -1e-20);
    assert.equal(formulaValue("=JACOBIP(1, 0, 0, 1E-20)"), 1e-20);
  });

  // Closed forms: Pₙ^(α,β) from its explicit sum (DLMF 18.5.8), C₂^(α)(0) = −α, L₁^(α)(x) = 1 + α − x.
  it("keeps parameters up to 1E+6 and near their lower bound, and a small or large argument at degree 1", () => {
    // Pure calls: a formula reads only 15 significant digits, which would make these two parameters equal.
    assert.ok(close(jacobi(2, -0.9999999999999999, -0.9999999999999998, 0.5), -0.1875, 1e-9));
    assert.ok(close(hermite(301, 1e-320), 3.2247888917467924e34), String(hermite(301, 1e-320)));
    assert.equal(formulaValue("=GEGENBAUER(3, 0, 1.5E+308)"), 0);
    assert.ok(close(formulaValue("=JACOBIP(2, 1E+6, 1E+6, 0)"), -250000.5), String(formulaValue("=JACOBIP(2, 1E+6, 1E+6, 0)")));
    assert.equal(formulaValue("=JACOBIP(1, 0, 0, 1E+308)"), 1e308);
    assert.equal(formulaValue("=JACOBIP(1, 1E+6, 0, -1)"), -1);
    assert.equal(formulaValue("=JACOBIP(1, 3, 3, 1E-20)"), 4e-20);
    assert.equal(formulaValue("=GEGENBAUER(2, 1E+6, 0)"), -1e6);
    assert.equal(formulaValue("=LAGUERRE(1, 1E+6, 1E+6)"), 1);
    assert.equal(formulaValue("=LAGUERRE(1, 1, 1E-20)"), 1e-20);
  });

  it("refuses a parameter past 1E+6", () =>
    ["=JACOBIP(2, 1E+110, 1E+110, 0)", "=JACOBIP(1, 0, 1000001, 0)", "=GEGENBAUER(2, 1E+308, 0)", "=LAGUERRE(1, 1E+20, 1E+20)"].forEach((formula) =>
      assert.equal(errorOf(formula), "#NUM!", formula),
    ));

  it("answers far into the tails (mpmath 1.3.0)", () => {
    assert.ok(close(formulaValue("=ERFCX(1.5E+308)"), 3.761263890318373e-309, 1e-6), String(formulaValue("=ERFCX(1.5E+308)")));
    assert.ok(close(formulaValue("=DAWSON(1E+308)"), 5e-309, 1e-6), String(formulaValue("=DAWSON(1E+308)")));
    assert.ok(close(formulaValue("=SHICHI(710)"), 1.5754578441031007e305), String(formulaValue("=SHICHI(710)")));
    assert.ok(close(formulaValue('=SHICHI(710, "Chi")'), 1.5754578441031007e305), String(formulaValue('=SHICHI(710, "Chi")')));
    assert.ok(close(formulaValue("=AIRY(-1E+12)"), -0.00042921836070697696, 1e-9), String(formulaValue("=AIRY(-1E+12)")));
    assert.ok(close(formulaValue('=AIRY(-1E+12, "Bi")'), -0.0003661713874892549, 1e-9), String(formulaValue('=AIRY(-1E+12, "Bi")')));
    assert.ok(close(formulaValue("=AIRY(-1E+13)"), -0.000226443300895512, 1e-8), String(formulaValue("=AIRY(-1E+13)")));
    assert.equal(formulaValue("=AIRY(1E+210)"), 0);
    assert.equal(errorOf('=AIRY(1E+210, "Bi")'), "#NUM!");
    assert.equal(errorOf("=AIRY(-1E+15)"), "#NUM!");
    assert.equal(formulaValue("=FRESNEL(1.34078079299425E+154)"), 0.5);
    assert.ok(close(formulaValue("=GEGENBAUER(2, -0.25, 2E+154)"), -1.5e308), String(formulaValue("=GEGENBAUER(2, -0.25, 2E+154)")));
  });

  it("caps a spherical Bessel order at 1,000,000 and refuses a left-out Gauss family", () => {
    assert.equal(formulaValue("=SPHBESSELJ(1000000, 0)"), 0);
    assert.equal(formulaValue("=SPHBESSELJ(1000000, 2000)"), 0);
    assert.equal(errorOf("=SPHBESSELJ(1000001, 0)"), "#NUM!");
    assert.equal(errorOf("=GAUSSNODES(, 2)"), "#VALUE!");
    assert.equal(errorOf('=GAUSSNODES("laguerre", 2, 171)'), "#NUM!");
  });
});

describe("the classical special functions where a step nears the end of a double (mpmath 1.3.0)", () => {
  const near = (actual: CellValue, expected: number, relative: number): boolean =>
    typeof actual === "number" && Math.abs(actual - expected) <= relative * Math.abs(expected);

  it("keeps a recurrence whose product passes the largest number though its next term does not", () => {
    const y = formulaValue("=SPHBESSELY(5000, 3696.75)");
    assert.ok(near(y, -1.5050525643410432e308, 1e-12), String(y));
    assert.ok(near(recurrenceStep(2, 1e308, 1.5e308), 5e307, 1e-12));
    assert.equal(recurrenceStep(2, 3, 1), 5);
  });

  it("answers Ci far out to its digits, from the auxiliary functions' asymptotic series past 1E8 and Lentz's fraction below", () => {
    const ci = formulaValue('=SICI(6E16, "Ci")');
    assert.ok(near(ci, 1.324163741755345e-17, 1e-14), String(ci));
    const farCi = formulaValue('=SICI(1.5146E+308, "Ci")');
    assert.ok(near(farCi, -6.55118496442341e-309, 1e-14), String(farCi));
    const [below, above] = [sici(99999999), sici(1e8)];
    assert.ok(Math.abs(below.cosine - 8.091447258041267e-9) <= 1e-14 * 8.1e-9, String(below.cosine));
    assert.ok(Math.abs(above.sine - 1.5707963304287473) <= 1e-15, String(above.sine));
  });

  it("takes Chebyshev polynomials of a high degree from their closed forms, which hold their digits near |x| = 1", () => {
    assert.ok(near(chebyshevT(1000000, 1.00000000000001), 1.0100086583447923, 1e-14));
    assert.ok(near(chebyshevU(1000000, 1.00000000000001), 1003335.0086734225, 1e-14));
    assert.ok(near(chebyshevT(999, 0.999999999), 0.9990021650180049, 1e-11));
    assert.ok(near(chebyshevT(1000, 0.999999999), 0.9990001666836619, 1e-14));
    assert.equal(chebyshevU(1001, -1), -1002);
    assert.equal(chebyshevT(1000, Number.NaN), Number.NaN);
    assert.deepEqual(
      [1001, 1002, 1004].map((n) => [chebyshevT(n, 0), chebyshevU(n, 0)]),
      [
        [0, 0],
        [-1, -1],
        [1, 1],
      ],
    );
    assert.equal(formulaValue("=1/CHEBYSHEVT(1001, 0)"), "#DIV/0!");
  });

  it("scales the recurrence up as well as down, so a small parameter's polynomial keeps its digits near the smallest normal number", () => {
    // C_n^(α)(x) → 2α·Tₙ(x)/n as α → 0 (DLMF 18.7.25), which the closed-form Tₙ gives here.
    const small = formulaValue("=GEGENBAUER(1000000, 2.23E-308, 1.0000000001)");
    assert.ok(typeof small === "number" && near(small, (2 * 2.23e-308 * chebyshevT(1000000, 1.0000000001)) / 1000000, 1e-7), String(small));
    // mpmath 1.3.0: 2.66666666666666658E150; a step that overflows after scaling up is taken again scaled down.
    assert.ok(near(formulaValue("=GEGENBAUER(3, 1E-300, 1E150)"), 2.6666666666666665e150, 1e-15));
  });

  it("puts an odd symmetric rule's middle node at exactly 0", () => {
    assert.equal(formulaValue('=INDEX(GAUSSNODES("legendre", 45), 23, 1)'), 0);
    assert.equal(formulaValue('=INDEX(GAUSSNODES("hermite", 7), 4, 1)'), 0);
    assert.equal(errorOf('=1/INDEX(GAUSSNODES("legendre", 45), 23, 1)'), "#DIV/0!");
  });
});

describe("the classical polynomials at the ends where they grow without oscillating, within the documented accuracy", () => {
  // Lₙ^(α)(0) = Pₙ^(α,β)(1) = Π(1 + α/k) and Pₙ^(α,0)(−1) = (−1)ⁿ (DLMF 18.6.1), the product summed in logarithms.
  const endValue = (n: number, alpha: number): number =>
    Math.exp(Array.from({ length: n }, (_, k) => Math.log1p(alpha / (k + 1))).reduce((sum, term) => sum + term, 0));
  const relative = (actual: number, expected: number): number => Math.abs(actual / expected - 1);

  it("holds about 1E-8 by a degree of 10,000 and 1E-4 by 1,000,000", () => {
    assert.ok(relative(laguerre(10000, 0, 0.2), endValue(10000, 0.2)) < 3e-8);
    assert.ok(relative(jacobi(10000, 0.2, 3, 1), endValue(10000, 0.2)) < 3e-8);
    assert.ok(relative(laguerre(1000000, 0, 0.2), endValue(1000000, 0.2)) < 1e-4);
  });

  it("costs about the degree times 3E-11 with a parameter of 10^6", () => {
    assert.ok(Math.abs(jacobi(10000, 999999.8, 0, -1) - 1) < 1e-6);
  });
});

describe("the classical special functions' shared answers and degree 0", () => {
  it("answers NaN at degree 0 for a NaN x, as at every other degree", () => {
    const degreeZero = [hermite(0, Number.NaN), laguerre(0, Number.NaN, 0.5), chebyshevT(0, Number.NaN), chebyshevU(0, Number.NaN)];
    assert.ok([...degreeZero, gegenbauer(0, 0.5, Number.NaN), jacobi(0, 0.5, 0.5, Number.NaN)].every(Number.isNaN));
    assert.equal(hermite(0, 0.3), 1);
  });

  it("hands each caller its own Airy values, so changing one cannot change a later answer", () => {
    airy(201).ai = 42;
    airy(Number.NaN).bi = 17;
    assert.equal(airy(300).ai, 0);
    assert.ok(Number.isNaN(airy(-1e15).bi));
  });

  it("rounds Ai and Ai' to 0 where they are below half the smallest subnormal (mpmath 1.3.0)", () => {
    assert.equal(airy(107.469).ai, 0);
    assert.equal(Math.abs(airy(107.7).aip), 0);
    assert.equal(airy(105).ai, 2.70062041745e-313);
  });
});

describe("the spherical Bessel functions where x is far past n(n + 1) (mpmath 1.3.0)", () => {
  it("keeps the Hankel expansion's phase correction that a recurrence rounds away", () => {
    const scale = 1 / 4e22;
    assert.ok(Math.abs(sphericalJ(1_000_000, 4e22) - 2.0175923839923932e-23) <= HANKEL_TOLERANCE * scale);
    assert.ok(Math.abs(sphericalY(1_000_000, 4e22) - 1.476252340237228e-23) <= HANKEL_TOLERANCE * scale);
    assert.deepEqual(hankelPair(0, 2), { j: Math.sin(2) / 2, y: -Math.cos(2) / 2 });
    assert.equal(hankelApplies(3, 11), false);
    assert.equal(hankelApplies(3, 12), true);
  });
});

describe("a phase reduced by whole turns of 2π (mpmath 1.3.0)", () => {
  it("stays within [−π, π] where the quotient passes 2^53, and is NaN from 2^70, where pairs no longer fix a phase", () => {
    assert.equal(ddReduceTwoPi(ddOf(1e18)).hi, -1.4521461422284583);
    assert.equal(ddReduceTwoPi(ddOf(-1e18)).hi, 1.4521461422284583);
    assert.equal(ddReduceTwoPi(ddOf(1e21)).hi, -0.7303362699738674);
    assert.equal(ddReduceTwoPi(ddOf(123.456)).hi, -2.2077061435917265);
    assert.ok(Number.isNaN(ddReduceTwoPi(ddOf(1.2e21)).hi));
    assert.ok(Number.isNaN(ddReduceTwoPi(ddOf(1e34)).hi));
  });
});

describe("the classical special functions' arguments", () => {
  it("reads a kind in any case, and refuses a kind or family it does not know", () => {
    assert.equal(formulaValue('=AIRY(1, "bi")'), formulaValue('=AIRY(1, "Bi")'));
    assert.equal(formulaValue('=FRESNEL(1, "c")'), formulaValue('=FRESNEL(1, "C")'));
    ['=AIRY(1, "Ci")', '=FRESNEL(1, "Si")', '=SICI(1, "Shi")', "=SHICHI(1, 2)", '=GAUSSNODES("chebyshev", 3)', "=GAUSSNODES(1, 3)"].forEach((formula) =>
      assert.equal(errorOf(formula), "#VALUE!", formula),
    );
  });

  it("propagates an argument's error and refuses text that is not a number", () => {
    assert.equal(errorOf("=AIRY(NA())"), "#N/A");
    assert.equal(errorOf('=DAWSON("x")'), "#VALUE!");
    assert.equal(errorOf("=JACOBIP(3, 1/0, 0, 0.5)"), "#DIV/0!");
    assert.equal(errorOf('=LAGUERRE(3, 0.5, "a")'), "#VALUE!");
    assert.equal(errorOf('=GAUSSNODES("legendre", NA())'), "#N/A");
  });

  it("spills element by element over an array; GAUSSNODES spills its rule", () => {
    const [[one, two] = []] = spilledBeside('=AIRY({1,2}, "Bi")', [[""]]);
    assert.ok(near(Number(one), airy(1).bi) && near(Number(two), airy(2).bi), `${String(one)}, ${String(two)}`);
    assert.deepEqual(spilledBeside("=HERMITE({0;1;2}, 1)", [[""]]), [[1], [2], [2]]);
    assert.deepEqual(spilledBeside('=GAUSSNODES("legendre", 1)', [[""]]), [[0, 2]]);
    const quadrature = formulaValue('=LET(r, GAUSSNODES("legendre", 10), SUMPRODUCT(CHOOSECOLS(r, 2), COS(CHOOSECOLS(r, 1))))');
    assert.ok(near(Number(quadrature), 2 * Math.sin(1)), String(quadrature));
  });

  it("is refused with too few or too many arguments", () => {
    ["=AIRY()", '=AIRY(1, "Ai", 1)', "=DAWSON(1, 2)", "=JACOBIP(1, 2, 3)", '=GAUSSNODES("legendre")', '=GAUSSNODES("laguerre", 2, 0, 1)'].forEach((formula) =>
      assert.equal(errorOf(formula), "#ERROR!", formula),
    );
  });
});

const SEED = Number(process.env["CLASSICAL_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
const between = (random: Random, low: number, high: number): number => low + random() * (high - low);

describe(`the classical special functions' identities over generated arguments (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const draws = (low: number, high: number): number[] => Array.from({ length: TRIALS }, () => between(random, low, high));

  it("the Airy Wronskian Ai·Bi′ − Ai′·Bi = 1/π", () =>
    draws(-30, 8).forEach((x) => {
      const { ai, aip, bi, bip } = airy(x);
      assert.ok(near(ai * bip - aip * bi, 1 / Math.PI, Math.abs(ai * bip) + Math.abs(aip * bi)), `${x}`);
    }));

  it("S and C are odd, and approach 1/2 as x grows", () =>
    draws(0, 50).forEach((x) => {
      const [plus, minus] = [fresnel(x), fresnel(-x)];
      assert.ok(plus.s === -minus.s && plus.c === -minus.c, `${x}`);
      assert.ok(x < 10 || (Math.abs(plus.s - 0.5) < 1 / (Math.PI * x) + 1e-15 && Math.abs(plus.c - 0.5) < 1 / (Math.PI * x) + 1e-15), `${x}`);
    }));

  it("Si′ = sin x/x, Ci′ = cos x/x, Shi′ = sinh x/x by a central difference", () =>
    draws(0.5, 30).forEach((x) => {
      const h = 1e-5 * x;
      const slope = (f: (t: number) => number): number => (f(x + h) - f(x - h)) / (2 * h);
      assert.ok(Math.abs(slope((t) => sici(t).sine) - Math.sin(x) / x) < 1e-7, `Si ${x}`);
      assert.ok(Math.abs(slope((t) => sici(t).cosine) - Math.cos(x) / x) < 1e-7, `Ci ${x}`);
      assert.ok(Math.abs(slope((t) => shichi(t).sine) - Math.sinh(x) / x) < 1e-7 * Math.cosh(x), `Shi ${x}`);
    }));
});

describe(`the classical special functions' inverses, recurrences and rules over generated arguments (seed ${SEED})`, () => {
  const random = seededRandom(SEED + 1);
  const draws = (low: number, high: number): number[] => Array.from({ length: TRIALS }, () => between(random, low, high));

  it("erf(erfinv(y)) = y and erfc(erfcinv(z)) = z", () =>
    draws(-1, 1)
      .filter((y) => y > -1)
      .forEach((y) => {
        assert.ok(near(erf(erfinv(y)), y, Math.abs(y) + 1e-300), `${y}`);
        const z = 10 ** between(random, -300, Math.log10(2));
        const x = erfcinv(z);
        // A relative error ε in x moves erfc(x) by about 2x²ε relative.
        assert.ok(Math.abs(erfc(x) - z) <= 1e-15 * (2 * x * x + 4) * z, `${z}`);
      }));

  it("ERFCX(x)·e^(−x²) = ERFC(x), and Dawson's F′ = 1 − 2xF", () =>
    draws(-5, 5).forEach((x) => {
      assert.ok(near(erfcx(x) * Math.exp(-x * x), erfc(x)), `${x}`);
      const h = 1e-5;
      const slope = (dawson(x + h) - dawson(x - h)) / (2 * h);
      assert.ok(Math.abs(slope - (1 - 2 * x * dawson(x))) < 1e-8, `${x}`);
    }));

  it("the spherical Bessel cross product jₙ·yₙ₋₁ − jₙ₋₁·yₙ = 1/x²", () =>
    draws(0.5, 200).forEach((x) => {
      const n = 1 + Math.floor(random() * 60);
      const left = sphericalJ(n, x) * sphericalY(n - 1, x) - sphericalJ(n - 1, x) * sphericalY(n, x);
      const size = Math.abs(sphericalJ(n, x) * sphericalY(n - 1, x)) + Math.abs(sphericalJ(n - 1, x) * sphericalY(n, x));
      assert.ok(Math.abs(left - 1 / (x * x)) <= 1e-11 * size, `${n}, ${x}: ${left}`);
    }));

  it("Tₙ(cos θ) = cos nθ, Uₙ(cos θ)·sin θ = sin (n + 1)θ, and Gegenbauer α = 1/2 is Legendre", () =>
    draws(0.01, Math.PI - 0.01).forEach((theta) => {
      const n = Math.floor(random() * 100);
      assert.ok(Math.abs(chebyshevT(n, Math.cos(theta)) - Math.cos(n * theta)) < 1e-12 * (n + 1), `${n}, ${theta}`);
      assert.ok(Math.abs(chebyshevU(n, Math.cos(theta)) * Math.sin(theta) - Math.sin((n + 1) * theta)) < 1e-12 * (n + 1), `${n}, ${theta}`);
      assert.ok(Math.abs(gegenbauer(n, 0.5, Math.cos(theta)) - legendre(n, Math.cos(theta))) < 1e-12 * (n + 1), `${n}, ${theta}`);
    }));

  it("Hₙ(−x) = (−1)ⁿHₙ(x), Jacobi with α = β = 0 is Legendre, and Lₙ(0) = 1", () =>
    draws(-1, 1).forEach((x) => {
      const n = Math.floor(random() * 40);
      assert.equal(hermite(n, -x), (n % 2 === 0 ? 1 : -1) * hermite(n, x));
      assert.ok(Math.abs(jacobi(n, 0, 0, x) - legendre(n, x)) < 1e-13 * (n + 1), `${n}, ${x}`);
      assert.ok(near(laguerre(n, 0, 0), 1), `${n}`);
    }));
});

describe("each Gauss rule's exactness on monomials", () => {
  it("an n-point rule integrates xᵐ exactly for every m up to 2n − 1, odd and even, in each family", () => {
    const families: [GaussFamily, number, (m: number) => number][] = [
      ["legendre", 0, (m) => (m % 2 === 0 ? 2 / (m + 1) : 0)],
      ["hermite", 0, (m) => (m % 2 === 0 ? gammaAccurate((m + 1) / 2) : 0)],
      ...LAGUERRE_ALPHAS.map((alpha): [GaussFamily, number, (m: number) => number] => ["laguerre", alpha, (m) => gammaAccurate(m + alpha + 1)]),
    ];
    const sizes = Array.from({ length: MOST_NODES }, (_, index) => index + 1);
    sizes.forEach((n) =>
      families.forEach(([family, a, moment]) => {
        const rule = gaussRule(family, n, a);
        Array.from({ length: 2 * n }, (_, m) => m).forEach((m) => {
          const terms = rule?.nodes.map((x, index) => (rule.weights[index] ?? 0) * x ** m) ?? [Number.NaN];
          const size = Math.max(
            terms.reduce((sum, term) => sum + Math.abs(term), 0),
            Math.abs(moment(m)),
          );
          const integral = terms.reduce((sum, term) => sum + term, 0);
          assert.ok(Math.abs(integral - moment(m)) <= 1e-12 * size, `${family} n=${n} α=${a} x^${m}: ${integral} vs ${moment(m)}`);
        });
      }),
    );
  });
});
