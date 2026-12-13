// ZETA, DIGAMMA, POLYGAMMA, BETA, GAMMAINC, BETAINC, EXPINT, EI, LAMBERTW, LEGENDRE, ELLIPK, ELLIPE and
// HYP2F1, which Excel and Google Sheets do not have. Checked against scipy.special 1.18.1 over generated
// grids (fixtures/special-functions-reference.json, from tests/tools/generate_special_functions_reference.py),
// against mpmath's value where scipy itself is loose, the domains and errors both ways, and generated
// arguments against identities each function must keep. Generated cases print their seed; rerun one with
// SPECIAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { digammaReal, hurwitzZeta, polygamma, riemannZeta } from "../../src/engine/functions/zeta-math.ts";
import { beta, gammaAccurate } from "../../src/engine/functions/gamma-real-math.ts";
import { incompleteBeta, incompleteGamma } from "../../src/engine/functions/incomplete-gamma-beta-math.ts";
import { exponentialIntegralE1, exponentialIntegralEi } from "../../src/engine/functions/exponential-integral-math.ts";
import { BRANCH_POINT, lambertW } from "../../src/engine/functions/lambert-w-math.ts";
import { ellipticE, ellipticK, legendre } from "../../src/engine/functions/legendre-elliptic-math.ts";
import { hypergeometric2F1 } from "../../src/engine/functions/hyp2f1-math.ts";

interface SpecialCase {
  function: string;
  args: (number | boolean)[];
  expected: number | string;
  source?: string;
}

const isSpecialCase = (value: unknown): value is SpecialCase =>
  isObject(value) &&
  typeof Reflect.get(value, "function") === "string" &&
  Array.isArray(Reflect.get(value, "args")) &&
  ["number", "string"].includes(typeof Reflect.get(value, "expected"));

// Relative error allowed against the reference. GAMMAINC and BETAINC are the engine's incomplete gamma
// and beta that GAMMA.DIST and BETA.DIST use, whose front factor e^(−x + a·ln x − ln Γ(a)) carries the
// rounding of terms near a·ln a; LEGENDRE is measured against max(|P|, 1), its size on [−1, 1].
const TOLERANCE = 1e-13;
const LOOSER: Readonly<Record<string, number>> = { GAMMAINC: 5e-13, BETAINC: 5e-13 };
const COLUMNS = ["A1", "B1", "C1", "D1"];
const IDENTITY_TOLERANCE = 1e-12;

const near = (actual: number, expected: number, scale = Math.abs(expected)): boolean =>
  Math.abs(actual - expected) <= IDENTITY_TOLERANCE * Math.max(scale, Number.MIN_VALUE);

const formulaFor = (testCase: SpecialCase): string => `=${testCase.function}(${testCase.args.map((_, index) => COLUMNS[index]).join(",")})`;

function closeEnough(testCase: SpecialCase, actual: CellValue | undefined): boolean {
  if (typeof testCase.expected === "string") return actual === testCase.expected || (isSpreadsheetErrorValue(actual) && actual.code === testCase.expected);
  if (typeof actual !== "number") return false;
  const scale = testCase.function === "LEGENDRE" ? Math.max(Math.abs(testCase.expected), 1) : Math.abs(testCase.expected);
  return Math.abs(actual - testCase.expected) <= (LOOSER[testCase.function] ?? TOLERANCE) * scale;
}

describe("the special functions against scipy.special (and mpmath where scipy is loose)", () => {
  const cases = referenceCases("special-functions-reference.json", isSpecialCase);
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
});

/** The error code a formula answers (a calculated sheet holds it as its text), or null for a value. */
const errorOf = (formula: string): string | null => {
  const value = formulaValue(formula);
  if (isSpreadsheetErrorValue(value)) return value.code;
  return typeof value === "string" && value.startsWith("#") ? value : null;
};

describe("the special functions' domains", () => {
  it("answers #NUM! at a pole, as scipy answers inf or nan there", () => {
    ["=ZETA(1)", "=ZETA(1, 2)", "=DIGAMMA(0)", "=DIGAMMA(-3)", "=POLYGAMMA(1, 0)", "=POLYGAMMA(2, -4)", "=BETA(-1, 2)", "=BETA(0, 1)"].forEach((formula) =>
      assert.equal(errorOf(formula), "#NUM!", formula),
    );
    ["=BETA(-1E10, 1)", "=BETA(-2147483647, 1)", "=BETA(1, -1E10)", "=BETA(-3, 1E10)"].forEach((formula) =>
      assert.equal(errorOf(formula), "#NUM!", `${formula}: past scipy's int range`),
    );
    ["=EXPINT(0)", "=EI(0)", "=ELLIPK(1)", "=HYP2F1(1, 1, 2, 1)", "=HYP2F1(1, 2, -1, 0.5)", "=HYP2F1(-2, 3, -1, 0.5)"].forEach((formula) =>
      assert.equal(errorOf(formula), "#NUM!", formula),
    );
  });

  it("answers #NUM! outside the real domain", () => {
    [
      "=ZETA(0.5, 2)",
      "=ZETA(2.5, -1.5)",
      "=ZETA(2, -3)",
      "=POLYGAMMA(-1, 2)",
      "=POLYGAMMA(1.5, 2)",
      "=GAMMAINC(-1, 1)",
      "=GAMMAINC(1, -1)",
      "=GAMMAINC(0, 0)",
    ].forEach((formula) => assert.equal(errorOf(formula), "#NUM!", formula));
    [
      "=BETAINC(-1, 1, 0.5)",
      "=BETAINC(1, 1, 1.5)",
      "=BETAINC(0, 0, 0.5)",
      "=EXPINT(-1)",
      "=LAMBERTW(-0.5)",
      "=LAMBERTW(-0.2, 1)",
      "=LAMBERTW(0.5, -1)",
    ].forEach((formula) => assert.equal(errorOf(formula), "#NUM!", formula));
    [
      "=LEGENDRE(1E308, 0.5)",
      "=LEGENDRE(-1E308, 0.5)",
      "=HYP2F1(-1E308, 1, 1, 0.5)",
      "=HYP2F1(-1E308, 2, -1.5E308, 0.25)",
      "=HYP2F1(2, -1E308, -1E308, 0.25)",
    ].forEach((formula) => assert.equal(errorOf(formula), "#NUM!", `${formula}: past the most terms summed`));
    ["=LAMBERTW(0, -1)", "=LEGENDRE(2.5, 0.3)", "=ELLIPK(1.5)", "=ELLIPE(1.5)", "=HYP2F1(1, 1, 2, 2)", "=EI(710)"].forEach((formula) =>
      assert.equal(errorOf(formula), "#NUM!", formula),
    );
  });
});

describe("the special functions' domains", () => {
  it("answers the known values at the domain's edges", () => {
    const known: [string, number][] = [
      ["=ZETA(-2)", 0],
      ["=ZETA(0)", -0.5],
      ["=ZETA(2, -1.5)", 9.379246644989124],
      ["=BETA(-2, 1)", -0.5],
      ["=BETA(-3, 2)", 1 / 6],
      ["=BETA(-5, 3)", -1 / 30],
      ["=BETA(-1.5, -0.5)", 0],
      ["=GAMMAINC(0, 1)", 1],
      ["=GAMMAINC(0, 1, TRUE)", 0],
      ["=GAMMAINC(2, 0)", 0],
      ["=BETAINC(0, 1, 0.5)", 1],
      ["=BETAINC(1, 0, 1)", 1],
      ["=LAMBERTW(-1/EXP(1))", -1],
      ["=LAMBERTW(-1/EXP(1), -1)", -1],
      ["=LAMBERTW(0)", 0],
      ["=LEGENDRE(-1, 0.3)", 1],
      ["=LEGENDRE(3, 2)", 17],
      ["=ELLIPE(1)", 1],
      ["=ELLIPK(0)", Math.PI / 2],
      ["=HYP2F1(-2, 3, 1, 2)", 13],
      ["=HYP2F1(-2, 3, -5, 0.5)", 1.75],
      ["=HYP2F1(1, 1, 3, 1)", 2],
      ["=HYP2F1(1, 2, -1, 0)", 1],
    ];
    known.forEach(([formula, expected]) =>
      assert.ok(Math.abs(Number(formulaValue(formula)) - expected) <= TOLERANCE * Math.max(Math.abs(expected), 1), formula),
    );
  });

  it("keeps EI's digits beside its root, where γ + ln x and the series cancel (mpmath at 50 digits)", () => {
    const nearRoot: [number, number][] = [
      [0.37250741078036664, -3.896180739905816e-12],
      [0.3725074107813666, -5.1196989365556847e-17],
      [0.3725074107823666, 3.896078345920522e-12],
    ];
    nearRoot.forEach(([x, expected]) =>
      assert.ok(Math.abs(Number(spilledBeside("=EI(A1)", [[x]])[0]?.[0]) - expected) <= TOLERANCE * Math.abs(expected), `EI(${x})`),
    );
  });
});

describe("the special functions' domains", () => {
  it("holds mpmath's value where a transformation cancels: HYP2F1 at a gap c − a − b a rounding off whole, BETA far apart", () => {
    const hard: [string, number][] = [
      ["=HYP2F1(-0.2, 2.3, 2.1, 0.95)", 0.444231345113148],
      ["=HYP2F1(-0.2, 2.3, 2.1, 0.99)", 0.18631872374457145],
      ["=HYP2F1(-0.2, 2.3, 2.1, 0.9999)", -0.5270359891504555],
      ["=HYP2F1(-0.2, 2.3, 2.1, 0.999999)", -1.2366945046656883],
      ["=HYP2F1(-1.3, 0.3, 1, 0.98)", 0.6655521248484563],
      ["=BETA(1E10, -0.2)", -582.1148568556664],
      ["=BETA(1E7, -0.2)", -146.2206392986959],
    ];
    hard.forEach(([formula, expected]) => assert.ok(near(Number(formulaValue(formula)), expected), `${formula}: ${String(formulaValue(formula))}`));
  });

  it("holds mpmath's BETA below zero, where Γ(a) and Γ(a + b)'s logs cancel and scipy loses digits", () => {
    const belowZero: [string, number][] = [
      ["=BETA(-9999999999.8, 0.2)", 0.0742812244274324],
      ["=BETA(0.2, -9999999999.8)", 0.0742812244274324],
      ["=BETA(-10000000.3, -0.4)", -2349.042052800692],
      ["=BETA(-2000000.25, 0.5)", -0.0012533139806512575],
      ["=BETA(1000.5, -3.7)", 31463731050.39849],
      ["=BETA(-1406646.395, -1.67)", 9600857443.043024],
    ];
    belowZero.forEach(([formula, expected]) => assert.ok(near(Number(formulaValue(formula)), expected), `${formula}: ${String(formulaValue(formula))}`));
  });

  it("answers scipy's value at a non-positive integer c, where the series is 0/0 or meets its pole", () => {
    const atPole: [string, number][] = [
      ["=HYP2F1(-2, 3, -2, 0.5)", 8],
      ["=HYP2F1(-2, 3, -2, -1)", 0.125],
      ["=HYP2F1(-2, 3, -3, 0.5)", 2.5],
      ["=HYP2F1(-1, 3, -1, 0.5)", 2.5],
      ["=HYP2F1(-1, 1.5, -1, 1.5)", 3.25],
      ["=HYP2F1(-1, -4, -1, 0.5)", -1],
      ["=HYP2F1(-4, -3, -4, -3)", 64],
      ["=HYP2F1(1.5, -4, -4, 0.5)", 2.64599609375],
      ["=HYP2F1(3, -2, -4, 0.5)", 2],
      ["=HYP2F1(-4, 1.5, -4, 0.9)", 31.622776601683803],
      ["=HYP2F1(0, 3, 0, 0.5)", 8],
      ["=HYP2F1(-2, 0, -3, 1.5)", 1],
      ["=HYP2F1(-1E308, 2, -1E308, 0.25)", 16 / 9],
      // scipy answers inf where the stopped polynomial sums to exactly 0; 0 is the function's value there.
      ["=HYP2F1(-4, -1, -2, 0.5)", 0],
    ];
    atPole.forEach(([formula, expected]) =>
      assert.ok(near(Number(formulaValue(formula)), expected, Math.max(Math.abs(expected), 1)), `${formula}: ${String(formulaValue(formula))}`),
    );
    ["=HYP2F1(-2, 3, -2, 1)", "=HYP2F1(-3, 3, -2, 0.5)", "=HYP2F1(1.5, -4, -4, 1.5)", "=HYP2F1(1.5, 3, -2, 0.5)", "=LAMBERTW(-1/EXP(1), 2)"].forEach(
      (formula) => assert.equal(errorOf(formula), "#NUM!", formula),
    );
  });
});

describe("the special functions' domains", () => {
  it("answers ZETA and POLYGAMMA far below zero at once, by q's fraction rather than a term per unit", () => {
    const farBelow: [string, number][] = [
      ["=ZETA(2, -10000000000.5)", 9.869604400989358],
      ["=POLYGAMMA(1, -10000000000.5)", 9.869604400989358],
      ["=ZETA(3, -12345.75)", 62.01255336387984],
      ["=ZETA(3, -10000000000.5)", 4.999999999e-21],
      ["=ZETA(7, -1000000000000.5)", 1.6666666666566667e-73],
    ];
    farBelow.forEach(([formula, expected]) => assert.ok(near(Number(formulaValue(formula)), expected), `${formula}: ${String(formulaValue(formula))}`));
  });

  it("propagates an argument's error and refuses text that is not a number", () => {
    assert.equal(errorOf("=ZETA(NA())"), "#N/A");
    assert.equal(errorOf('=GAMMAINC(1, 1, "x")'), "#VALUE!");
    assert.equal(errorOf("=HYP2F1(1, 1, 1/0, 0.5)"), "#DIV/0!");
    assert.equal(errorOf('=LEGENDRE("two", 0.5)'), "#VALUE!");
    assert.equal(errorOf("=LAMBERTW(1, NA())"), "#N/A");
  });

  it("spills element by element over an array", () => {
    const [[two, four] = []] = spilledBeside("=ZETA({2,4})", [[""]]);
    assert.ok(near(Number(two), Math.PI ** 2 / 6) && near(Number(four), Math.PI ** 4 / 90), `${String(two)}, ${String(four)}`);
    assert.deepEqual(spilledBeside("=LEGENDRE({0;1;2}, 1)", [[""]]), [[1], [1], [1]]);
  });

  it("is refused with too few or too many arguments", () => {
    ["=ZETA()", "=ZETA(2, 1, 1)", "=HYP2F1(1, 1, 1)", "=GAMMAINC(1, 1, TRUE, 1)", "=LAMBERTW(1, 0, 0)"].forEach((formula) =>
      assert.equal(errorOf(formula), "#ERROR!", formula),
    );
  });
});

const SEED = Number(process.env["SPECIAL_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
const between = (random: Random, low: number, high: number): number => low + random() * (high - low);

describe(`the special functions' identities over generated arguments (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const draws = (count: number, low: number, high: number): number[][] =>
    Array.from({ length: TRIALS }, () => Array.from({ length: count }, () => between(random, low, high)));

  it("ζ(s, q) = q^−s + ζ(s, q + 1), and ζ(s) = ζ(s, 1)", () =>
    draws(2, 1.1, 20).forEach(([s = 2, q = 1]) => {
      assert.ok(near(hurwitzZeta(s, q), q ** -s + hurwitzZeta(s, q + 1)), `${s}, ${q}`);
      assert.ok(near(riemannZeta(s), hurwitzZeta(s, 1)), `${s}`);
    }));

  it("ψ(x + 1) = ψ(x) + 1/x, and ψ⁽ⁿ⁾(x + 1) = ψ⁽ⁿ⁾(x) + (−1)ⁿ n!/xⁿ⁺¹", () =>
    draws(1, -20, 30).forEach(([x = 1]) => {
      const scale = Math.abs(digammaReal(x)) + Math.abs(1 / x);
      assert.ok(near(digammaReal(x + 1), digammaReal(x) + 1 / x, scale), `${x}`);
      const n = 1 + Math.floor(random() * 4);
      const step = ((n % 2 === 0 ? 1 : -1) * gammaAccurate(n + 1)) / x ** (n + 1);
      assert.ok(near(polygamma(n, x + 1), polygamma(n, x) + step, Math.abs(polygamma(n, x)) + Math.abs(step)), `${n}, ${x}`);
    }));

  it("B(a, b) = B(b, a) = B(a + 1, b) + B(a, b + 1)", () =>
    draws(2, 0.01, 40).forEach(([a = 1, b = 1]) => {
      assert.equal(beta(a, b), beta(b, a));
      assert.ok(near(beta(a, b), beta(a + 1, b) + beta(a, b + 1)), `${a}, ${b}`);
    }));

  it("P(a, x) + Q(a, x) = 1, and I_x(a, b) = 1 − I_(1−x)(b, a)", () =>
    draws(3, 0.01, 60).forEach(([a = 1, b = 1, scale = 1]) => {
      const x = random() * scale;
      assert.ok(near(incompleteGamma(a, x, false) + incompleteGamma(a, x, true), 1), `${a}, ${x}`);
      const p = random();
      assert.ok(near(incompleteBeta(a, b, p), 1 - incompleteBeta(b, a, 1 - p), 1), `${a}, ${b}, ${p}`);
    }));

  it("Ei(−x) = −E₁(x), and E₁ falls while Ei rises", () =>
    draws(1, 0.001, 50).forEach(([x = 1]) => {
      assert.equal(exponentialIntegralEi(-x), -exponentialIntegralE1(x));
      assert.ok(exponentialIntegralE1(x * 1.01) < exponentialIntegralE1(x) && exponentialIntegralEi(x * 1.01) > exponentialIntegralEi(x), `${x}`);
    }));

  it("W(x)·e^W(x) = x on both branches", () =>
    draws(1, 0, 1).forEach(([u = 0.5]) => {
      const x = BRANCH_POINT + u * (1 - BRANCH_POINT) * 10 ** between(random, 0, 6);
      const w = lambertW(x, 0);
      assert.ok(near(w * Math.exp(w), x, Math.abs(x) + Math.abs(w * Math.exp(w) * 1e-3)), `W0(${x}) = ${w}`);
      const negative = BRANCH_POINT * u;
      const lower = lambertW(negative, -1);
      assert.ok(lower <= -1 && near(lower * Math.exp(lower), negative, Math.abs(negative) * (1 + Math.abs(lower))), `W-1(${negative}) = ${lower}`);
    }));

  it("Pₙ(1) = 1, |Pₙ(x)| ≤ 1 on [−1, 1], and Legendre's relation E(m)K(1 − m) + E(1 − m)K(m) − K(m)K(1 − m) = π/2", () =>
    draws(1, -1, 1).forEach(([x = 0]) => {
      const n = Math.floor(random() * 300);
      assert.equal(legendre(n, 1), 1);
      assert.ok(Math.abs(legendre(n, x)) <= 1 + IDENTITY_TOLERANCE, `${n}, ${x}`);
      const m = Math.abs(x);
      const relation = ellipticE(m) * ellipticK(1 - m) + ellipticE(1 - m) * ellipticK(m) - ellipticK(m) * ellipticK(1 - m);
      assert.ok(m === 0 || near(relation, Math.PI / 2), `${m}: ${relation}`);
    }));

  it("₂F₁ keeps its closed forms: (1 − x)^−a for c = b, and −ln(1 − x)/x for a = b = 1, c = 2", () =>
    draws(3, -6, 6).forEach(([a = 1, b = 1, u = 0]) => {
      const x = u < 0 ? -(10 ** (-u / 2)) : u / 6.5;
      assert.ok(near(hypergeometric2F1(a, b, b, x), (1 - x) ** -a), `${a}, ${b}, ${x}`);
      assert.ok(x === 0 || near(hypergeometric2F1(1, 1, 2, x), -Math.log1p(-x) / x), `${x}`);
    }));
});
