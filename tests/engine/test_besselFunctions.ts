// Bessel functions (#468): BESSELI, BESSELJ, BESSELK and BESSELY against Microsoft's examples and
// error rules, against 50-digit mpmath values (large x, large orders, both sides of each method's
// switch), and generated checks of the recurrences and the two Wronskians, which tie J to Y and I to
// K computed by different methods. Rerun with BESSEL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { besselI, besselJ, besselK, besselY } from "../../src/engine/functions/bessel-math.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const REFERENCE_ULPS = 64;
const closeRelative = (actual: number | null, expected: number, ulps: number, label: string): void => {
  assert.ok(actual !== null, `${label}: not attempted`);
  assert.ok(Math.abs(actual - expected) <= ulps * Number.EPSILON * Math.abs(expected), `${label}: ${actual} vs ${expected}`);
};

type Kind = "J" | "Y" | "I" | "K";
const FUNCTIONS: Record<Kind, (x: number, n: number) => number | null> = { J: besselJ, Y: besselY, I: besselI, K: besselK };

// mpmath.besselj / bessely / besseli / besselk at 50 digits, rounded to the nearest double.
const REFERENCES: readonly (readonly [Kind, number, number, number])[] = [
  ["J", 1e-100, 0, 1],
  ["J", 1e-100, 1, 5e-101],
  ["J", 0.999, 3, 0.019507190697469017],
  ["J", 1.9, 2, 0.3299257276923872],
  ["J", -7.7, 3, 0.27869709340970183],
  ["J", 24.9, 0, 0.0832459683530155],
  ["J", 30, 1, -0.11875106261662294],
  ["J", 57.5, 30, 0.03669728657840712],
  ["J", 1000, 5, 0.0050254069452331865],
  ["J", 100000, 1, 0.0018467575628825677],
  ["J", 0.1, 100, 8.452516535121789e-289],
  ["J", 333.3, 500, 1.4558150669252718e-49],
  ["Y", 1e-100, 0, -146.66092407099424],
  ["Y", 0.001, 0, -4.471416611375923],
  ["Y", 0.5, 1, -1.471472392670243],
  ["Y", 1.001, 0, 0.0890377424468586],
  ["Y", 2.5, 1, 0.1459181379667858],
  ["Y", 19.3, 2, 0.042900456807588735],
  ["Y", 25, 0, -0.12724943226800614],
  ["Y", 1000, 10, -0.005949000574162668],
  ["Y", 1.9, 100, -5.063520073257838e157],
  ["I", 1e-100, 1, 5e-101],
  ["I", 0.1, 0, 1.0025015629340956],
  ["I", 1.5, 1, 0.9816664285779075],
  ["I", -5, 3, -10.331150169151138],
  ["I", 100, 30, 1.2061548704498434e40],
  ["I", 700, 500, 2.953325585869749e227],
  ["I", 0.1, 100, 8.45293498689205e-289],
  ["K", 0.001, 0, 7.023688800562382],
  ["K", 1.5, 1, 0.2773878004568438],
  ["K", 2, 0, 0.11389387274953344],
  ["K", 2.01, 1, 0.1380408773192077],
  ["K", 20, 5, 1.0538660139974233e-9],
  ["K", 100, 500, 2.7313831719901783e279],
  ["K", 700, 500, 1.9680801591738792e-231],
];

describe("Bessel functions", () => {
  it("answer Microsoft's examples (J and K: Microsoft's page rounds a less exact value)", () => {
    // Microsoft's page shows nine decimals: 0.981666428 (the exact 0.98166642858 cut, not rounded)
    // and 0.145918138; and 0.329925829 for J2(1.9) and 0.277387804 for K1(1.5), where the exact values
    // are 0.3299257277 and 0.2773878005.
    const DOCUMENTED_DIGITS = 1e-9;
    assert.ok(Math.abs(Number(formulaValue("=BESSELI(1.5,1)")) - 0.981666428) < DOCUMENTED_DIGITS);
    assert.ok(Math.abs(Number(formulaValue("=BESSELY(2.5,1)")) - 0.145918138) < DOCUMENTED_DIGITS);
    closeRelative(Number(formulaValue("=BESSELJ(1.9,2)")), 0.3299257276923872, REFERENCE_ULPS, "BESSELJ(1.9,2)");
    closeRelative(Number(formulaValue("=BESSELK(1.5,1)")), 0.2773878004568438, REFERENCE_ULPS, "BESSELK(1.5,1)");
  });

  it("agree with 50-digit values: tiny x, past each method's switch, and at large x and orders", () => {
    REFERENCES.forEach(([kind, x, n, expected]) => closeRelative(FUNCTIONS[kind](x, n), expected, REFERENCE_ULPS, `${kind}(${x}, ${n})`));
  });

  it("truncate the order, and refuse what Microsoft's pages refuse", () => {
    assert.equal(formulaValue("=BESSELJ(1.9,2.9)"), formulaValue("=BESSELJ(1.9,2)"));
    [
      ["=BESSELJ(1,-1)", "#NUM!"],
      ["=BESSELI(1,-0.5)", "#NUM!"],
      ["=BESSELK(0,1)", "#NUM!"],
      ["=BESSELY(-1,1)", "#NUM!"],
      ['=BESSELJ("a",1)', "#VALUE!"],
      ["=BESSELJ(TRUE,1)", "#VALUE!"],
      ['=BESSELY(1,"b")', "#VALUE!"],
      ["=BESSELK(NA(),1)", "#N/A"],
      ["=BESSELI(800,0)", "#NUM!"],
      ["=BESSELY(0.001,200)", "#NUM!"],
    ].forEach(([formula, expected]) => assert.equal(formulaValue(formula ?? ""), expected, formula));
  });

  it("answer at 0 and for negative x as the functions' symmetry says", () => {
    assert.equal(formulaValue("=BESSELJ(0,0)"), 1);
    assert.equal(formulaValue("=BESSELJ(0,3)"), 0);
    assert.equal(formulaValue("=BESSELI(0,0)"), 1);
    assert.equal(formulaValue("=BESSELJ(1E-100,0)"), 1);
    assert.equal(formulaValue("=BESSELY(1E-310,1)"), "#NUM!");
    assert.equal(formulaValue("=BESSELK(1E+15,0)"), 0);
    assert.equal(formulaValue("=BESSELK(1E+300,3)"), 0);
    // An order past the longest recurrence is not attempted; one whose value is below the smallest
    // number is 0 without a recurrence.
    assert.equal(formulaValue("=BESSELJ(1E+15,1E+14)"), "#NUM!");
    assert.equal(formulaValue("=BESSELJ(1,1E+9)"), 0);
    assert.equal(formulaValue("=BESSELI(1,1E+9)"), 0);
    assert.equal(formulaValue("=BESSELI(1E+6,1E+9)"), 0);
    assert.equal(formulaValue("=BESSELI(1E+9,1E+6)"), "#NUM!");
    assert.equal(formulaValue("=BESSELJ(-2,3)"), -Number(formulaValue("=BESSELJ(2,3)")));
    assert.equal(formulaValue("=BESSELI(-2,2)"), formulaValue("=BESSELI(2,2)"));
  });
});

describe("Bessel functions", () => {
  it("never answer #ERROR! however large or small x and n", () => {
    const XS = [
      "5E-324",
      "1E-320",
      "-1E-320",
      "1E-308",
      "1E-300",
      "1",
      "-1",
      "700",
      "-745",
      "1E+7",
      "1E+15",
      "-1E+15",
      "1.7E+308",
      "-1.7E+308",
      "1.7976931348623157E+308",
      "-1.7976931348623157E+308",
    ];
    const NS = ["0", "1", "2", "50", "1E+5", "3E+5"];
    ["BESSELI", "BESSELJ", "BESSELK", "BESSELY"].forEach((name) =>
      XS.forEach((x) =>
        NS.forEach((n) => {
          const value = formulaValue(`=${name}(${x},${n})`);
          assert.ok(value === "#NUM!" || (typeof value === "number" && Number.isFinite(value)), `${name}(${x},${n}) = ${String(value)}`);
        }),
      ),
    );
    assert.equal(formulaValue("=BESSELK(1.7976931348623157E+308,0)"), 0);
    // At the smallest subnormal x, x / 2 rounds to 0; mpmath at that double's exact value:
    closeRelative(Number(formulaValue("=BESSELY(5E-324,0)")), -473.9990734230043, REFERENCE_ULPS, "Y0(5e-324)");
    closeRelative(Number(formulaValue("=BESSELK(5E-324,0)")), 744.5560034370397, REFERENCE_ULPS, "K0(5e-324)");
    closeRelative(Number(formulaValue("=BESSELK(1E-310,0)")), 713.9173103438126, REFERENCE_ULPS, "K0(1e-310)");
    assert.equal(formulaValue("=BESSELI(1E-308,1)"), 5e-309);
    assert.equal(formulaValue("=BESSELK(1E-308,1)"), 1e308);
    closeRelative(Number(formulaValue("=BESSELY(1E-308,1)")), -6.366197723675814e307, REFERENCE_ULPS, "Y1(1e-308)");
  });

  it("go element by element over an array", () => {
    const row = spilledBeside("=BESSELJ({0,1},0)", [[""]])[0] ?? [];
    assert.equal(row[0], 1);
    closeRelative(Number(row[1]), 0.7651976865579666, REFERENCE_ULPS, "J0(1)");
  });
});

const baseSeed = Number(process.env["BESSEL_SEED"] ?? Date.now() % 1_000_000);
const GENERATED = 300;
const IDENTITY_TOLERANCE = 1e-12;

/** x spread over the methods' ranges, from 0.01 to 10^3. */
const randomX = (random: Random): number => 10 ** (random() * 5 - 2);
const randomOrder = (random: Random): number => 1 + Math.floor(random() * 40);

/** Whether `left` and `right` agree relative to the largest of `scales`. */
const agree = (left: number, right: number, scales: readonly number[]): boolean =>
  Math.abs(left - right) <= IDENTITY_TOLERANCE * Math.max(...scales.map(Math.abs));

const value = (kind: Kind, x: number, n: number): number => FUNCTIONS[kind](x, n) ?? Number.NaN;

describe(`Bessel identities on generated x and n (seed ${baseSeed})`, () => {
  const random = seededRandom(baseSeed);
  const cases = Array.from({ length: GENERATED }, () => ({ x: randomX(random), n: randomOrder(random) }));

  it("J_{n−1} + J_{n+1} = (2n/x) J_n", () => {
    cases.forEach(({ x, n }) => {
      const [below, at, above] = [value("J", x, n - 1), value("J", x, n), value("J", x, n + 1)];
      assert.ok(agree(below + above, ((2 * n) / x) * at, [below, above, ((2 * n) / x) * at]), `seed ${baseSeed}: J at x=${x}, n=${n}`);
    });
  });

  it("J_{n+1} Y_n − J_n Y_{n+1} = 2/(πx), tying J (Miller, Hankel) to Y (Neumann, Hankel, upward)", () => {
    cases
      .filter(({ x, n }) => Number.isFinite(value("Y", x, n + 1)))
      .forEach(({ x, n }) => {
        const [first, second] = [value("J", x, n + 1) * value("Y", x, n), value("J", x, n) * value("Y", x, n + 1)];
        const expected = 2 / (Math.PI * x);
        assert.ok(agree(first - second, expected, [first, second, expected]), `seed ${baseSeed}: x=${x}, n=${n}`);
      });
  });

  it("I_n K_{n+1} + I_{n+1} K_n = 1/x, tying I (series) to K (series or fraction, upward)", () => {
    cases
      .filter(({ x }) => x < 700)
      .forEach(({ x, n }) => {
        const [first, second] = [value("I", x, n) * value("K", x, n + 1), value("I", x, n + 1) * value("K", x, n)];
        assert.ok(agree(first + second, 1 / x, [first, second, 1 / x]), `seed ${baseSeed}: x=${x}, n=${n}`);
      });
  });
});
