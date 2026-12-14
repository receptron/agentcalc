// STRUVE, the Struve functions H_v and L_v of a real order, which Excel and Google Sheets do not have. Checked
// against scipy.special 1.18.1 over a generated grid (fixtures/struve-reference.json, from
// tests/tools/generate_struve_reference.py), against mpmath's value where scipy itself is loose, the domain and
// errors both ways, closed forms at half-integer orders, and generated arguments against the recurrences each
// function keeps. Generated cases print their seed; rerun one with STRUVE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { MAX_ORDER, struveAtZero, struveValue, type StruveKind } from "../../src/engine/functions/struve-math.ts";
import { gammaAccurate } from "../../src/engine/functions/gamma-real-math.ts";

interface StruveCase {
  function: string;
  args: [number, number, StruveKind];
  expected: number | string;
  scale?: number;
  source?: string;
}

const isStruveCase = (value: unknown): value is StruveCase =>
  isObject(value) &&
  Reflect.get(value, "function") === "STRUVE" &&
  Array.isArray(Reflect.get(value, "args")) &&
  ["number", "string"].includes(typeof Reflect.get(value, "expected"));

// Error allowed against the reference, relative to the case's scale.
const TOLERANCE = 2e-14;
const IDENTITY_TOLERANCE = 1e-12;
// Below x = 20, H within this of its scale may be #NUM!: its series has cancelled past what a pair of doubles holds.
const NEAR_ZERO = 1e-6;
const OSCILLATING_FROM = 20;
const KINDS: readonly StruveKind[] = ["H", "L"];

function closeEnough(testCase: StruveCase, actual: CellValue | undefined): boolean {
  if (typeof testCase.expected === "string") return isSpreadsheetErrorValue(actual) ? actual.code === testCase.expected : actual === testCase.expected;
  if (typeof actual !== "number") return false;
  const scale = testCase.scale ?? Math.abs(testCase.expected);
  return Math.abs(actual - testCase.expected) <= TOLERANCE * Math.max(scale, Number.MIN_VALUE);
}

describe("STRUVE against scipy.special (and mpmath where scipy is loose)", () => {
  const cases = referenceCases("struve-reference.json", isStruveCase);
  KINDS.forEach((kind) => {
    it(`${kind} over its grid`, () =>
      cases
        .filter((testCase) => testCase.args[2] === kind)
        .forEach((testCase) => {
          const actual = spilledBeside("=STRUVE(A1,B1,C1)", [testCase.args])[0]?.[0];
          assert.ok(
            closeEnough(testCase, actual),
            `STRUVE(${testCase.args.join(", ")}): ${String(actual)} vs ${String(testCase.expected)} (${testCase.source ?? "scipy"})`,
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

describe("STRUVE's domain and arguments", () => {
  it("answers at x = 0: 0 above order −1, 2/π at −1, 0 at −3/2, −5/2, …; #NUM! at any other order below −1", () => {
    [0, 0.5, -0.5, -0.99, 3, MAX_ORDER, -1.5, -2.5, -MAX_ORDER + 0.5].forEach((v) =>
      KINDS.forEach((kind) => assert.equal(struveValue(v, 0, kind), 0, `${kind} ${v}`)),
    );
    assert.equal(formulaValue("=STRUVE(-1, 0)"), 2 / Math.PI);
    assert.equal(formulaValue('=STRUVE(-1, 0, "L")'), 2 / Math.PI);
    ["=STRUVE(-2, 0)", "=STRUVE(-1.2, 0)", '=STRUVE(-3, 0, "L")', "=STRUVE(-1.0000001, 0)"].forEach((formula) =>
      assert.equal(errorOf(formula), "#NUM!", formula),
    );
    assert.ok(Number.isNaN(struveAtZero(-7.25)));
  });

  it("takes x < 0 at a whole order, by f(−x) = (−1)^(v+1)·f(x), and answers #NUM! at any other", () => {
    [0, 1, 2, -1, -2, 7].forEach((v) =>
      KINDS.forEach((kind) => assert.equal(struveValue(v, -2.5, kind), (v % 2 === 0 ? -1 : 1) * struveValue(v, 2.5, kind), `${kind} ${v}`)),
    );
    ["=STRUVE(0.5, -2)", '=STRUVE(-1.5, -2, "L")', "=STRUVE(1E-9, -1)"].forEach((formula) => assert.equal(errorOf(formula), "#NUM!", formula));
  });

  it("answers #NUM! past the order limit and past a double's range, and a number just inside the limit", () => {
    [`=STRUVE(${MAX_ORDER + 0.001}, 2)`, `=STRUVE(${-MAX_ORDER - 1}, 300)`, '=STRUVE(0, 800, "L")', "=STRUVE(200, 1E5)", "=STRUVE(0, 1E300)"].forEach(
      (formula) => assert.equal(errorOf(formula), "#NUM!", formula),
    );
    [`=STRUVE(${MAX_ORDER}, 300)`, `=STRUVE(${-MAX_ORDER}, 300, "L")`, "=STRUVE(0, 1E15)"].forEach((formula) =>
      assert.equal(typeof formulaValue(formula), "number", formula),
    );
  });
});

describe("STRUVE at the edges of a double and of its methods", () => {
  it("keeps its digits where (x/2)² underflows or x is subnormal, where a term on the way overflows, and at a huge x for an order whose H grows (mpmath)", () => {
    const references: [number, number, StruveKind, number][] = [
      [-2, 1e-200, "H", -6.366197723675813e199],
      [-2, 1e-200, "L", -6.366197723675813e199],
      [-0.5, 1.5e-323, "H", 3.0718005745332645e-162],
      [-0.5, 1.5e-323, "L", 3.0718005745332645e-162],
      [50.5, 68000000, "H", 1.1927696631869741e308],
      [-0.5, 1e17, "H", -1.1720710149675633e-9],
      [-3.75, 1e-110, "H", -1.3773245598417977e303],
      [-3.75, 1e-110, "L", -1.3773245598417977e303],
      [1, 1e20, "H", 0.6366197723608833],
      [2, 1e20, "H", 2.1220659078919377e19],
      [1.5, 1e22, "H", 39894228040.14327],
      [2, 1e301, "H", 2.1220659078919378e300],
      [1.46875, 1e308, "H", 9.793039174978535e143],
    ];
    references.forEach(([v, x, kind, expected]) =>
      assert.ok(Math.abs(struveValue(v, x, kind) - expected) <= TOLERANCE * Math.abs(expected), `${kind} ${v} at ${x}: ${struveValue(v, x, kind)}`),
    );
  });

  it("answers #NUM! where its digits are lost: past the phase it can carry, and at a zero of H below x = 20", () => {
    ["=STRUVE(-0.5, 4E20)", "=STRUVE(0.5, 6.28318531)", "=STRUVE(0.5, 1E300)", "=STRUVE(1, 1E22)"].forEach((formula) =>
      assert.equal(errorOf(formula), "#NUM!", formula),
    );
  });

  it("reads the kind in any case, H when left out, and answers #VALUE! for any other", () => {
    assert.equal(formulaValue('=STRUVE(2.5, 3, "h")'), formulaValue("=STRUVE(2.5, 3)"));
    assert.equal(formulaValue('=STRUVE(2.5, 3, "l")'), formulaValue('=STRUVE(2.5, 3, "L")'));
    ['=STRUVE(1, 2, "K")', '=STRUVE(1, 2, "")', "=STRUVE(1, 2, 1)", '=STRUVE("a", 2)', '=STRUVE(1, "b")'].forEach((formula) =>
      assert.equal(errorOf(formula), "#VALUE!", formula),
    );
  });

  it("passes an argument's error through and answers element by element over an array", () => {
    assert.equal(errorOf("=STRUVE(1/0, 2)"), "#DIV/0!");
    assert.equal(errorOf("=STRUVE(1, 2, NA())"), "#N/A");
    const row = spilledBeside("=STRUVE(A1:C1, 2)", [[0.5, -0.5, 1]])[0] ?? [];
    assert.deepEqual(
      row,
      [0.5, -0.5, 1].map((v) => struveValue(v, 2, "H")),
    );
  });

  it("answers #NUM! for NaN and infinite arguments", () =>
    [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY].forEach((bad) =>
      KINDS.forEach((kind) => {
        assert.ok(Number.isNaN(struveValue(bad, 1, kind)));
        assert.ok(Number.isNaN(struveValue(1, bad, kind)));
      }),
    ));
});

const SEED = Number(process.env["STRUVE_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
const between = (random: Random, low: number, high: number): number => low + random() * (high - low);
const envelope = (x: number): number => Math.sqrt(2 / (Math.PI * x));

/** (x/2)^v / (√π·Γ(v + 3/2)), the inhomogeneous term of both recurrences, for orders where Γ stays finite. */
const forcing = (v: number, x: number): number => Math.pow(x / 2, v) / (Math.sqrt(Math.PI) * gammaAccurate(v + 1.5));

describe(`STRUVE's identities over generated arguments (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const draws = (): [number, number][] => Array.from({ length: TRIALS }, () => [between(random, -40, 40), 10 ** between(random, -2, 2.5)]);

  it("H_(v−1) + H_(v+1) = (2v/x)·H_v + (x/2)^v/(√π·Γ(v + 3/2)) (DLMF 11.4.23)", () =>
    draws().forEach(([v, x]) => {
      const [below, at, above, inhomogeneous] = [struveValue(v - 1, x, "H"), struveValue(v, x, "H"), struveValue(v + 1, x, "H"), forcing(v, x)];
      const size = Math.abs(below) + Math.abs(above) + Math.abs((2 * v * at) / x) + Math.abs(inhomogeneous) + envelope(x);
      if (!Number.isFinite(size)) return;
      assert.ok(Math.abs(below + above - (2 * v * at) / x - inhomogeneous) <= IDENTITY_TOLERANCE * size, `v ${v}, x ${x}`);
    }));

  it("L_(v−1) − L_(v+1) = (2v/x)·L_v + (x/2)^v/(√π·Γ(v + 3/2)) (DLMF 11.4.25)", () =>
    draws().forEach(([v, x]) => {
      const [below, at, above, inhomogeneous] = [struveValue(v - 1, x, "L"), struveValue(v, x, "L"), struveValue(v + 1, x, "L"), forcing(v, x)];
      const size = Math.abs(below) + Math.abs(above) + Math.abs((2 * v * at) / x) + Math.abs(inhomogeneous);
      if (!Number.isFinite(size)) return;
      assert.ok(Math.abs(below - above - (2 * v * at) / x - inhomogeneous) <= IDENTITY_TOLERANCE * size, `v ${v}, x ${x}`);
    }));

  it("the closed forms at orders ±1/2 and ±3/2 (DLMF 11.4.5–11.4.12)", () =>
    Array.from({ length: TRIALS }, () => 10 ** between(random, -1, 2.5)).forEach((x) => {
      const root = envelope(x);
      const forms: [number, StruveKind, number, number][] = [
        [0.5, "H", root * (1 - Math.cos(x)), 2 * root],
        [-0.5, "H", root * Math.sin(x), root],
        [-1.5, "H", root * (Math.cos(x) - Math.sin(x) / x), root * (1 + 1 / x)],
        [0.5, "L", root * (Math.cosh(x) - 1), root * Math.cosh(x)],
        [-0.5, "L", root * Math.sinh(x), root * Math.cosh(x)],
        [-1.5, "L", root * (Math.cosh(x) - Math.sinh(x) / x), root * Math.cosh(x) * (1 + 1 / x)],
      ];
      forms.forEach(([v, kind, expected, size]) => {
        if (!Number.isFinite(size)) return;
        const value = struveValue(v, x, kind);
        if (Number.isNaN(value)) {
          assert.ok(kind === "H" && x < OSCILLATING_FROM && Math.abs(expected) <= NEAR_ZERO * size, `${kind} ${v} at ${x}: #NUM! away from a zero`);
          return;
        }
        assert.ok(Math.abs(value - expected) <= IDENTITY_TOLERANCE * size, `${kind} ${v} at ${x}`);
      });
    }));
});
