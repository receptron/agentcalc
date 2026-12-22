// A probability scaled by a power of 2 after its last rounding is rounded twice where it is subnormal (#178): a
// two-sided t p, twice the smaller F tail, McNemar's exact p and the t mass between 0 and a subnormal t. Checked against
// mpmath in units of the smallest double (tests/tools/generate_scaled_tail_once_reference.py), through each caller,
// and the rule itself: a normal answer is the plain product, as it always was.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { betaCdf, fTwoSided } from "../../src/engine/functions/distribution-families-math.ts";
import { doubledStudentTail, normalUpperTail, studentUpperTail, tTestProbability } from "../../src/engine/functions/distribution-math.ts";
import { dunnettTail, loadingsOf } from "../../src/engine/functions/dunnett-tail-math.ts";
import { inference } from "../../src/engine/functions/ols-math.ts";
import { valuesOf } from "./formulaColumns.ts";
import { mcnemar } from "../../src/engine/functions/proportion-tests-math.ts";
import { regularizedGammaUpper } from "../../src/engine/functions/special-functions.ts";
import { scaledOnce } from "../../src/engine/functions/scaled-once-math.ts";
import { studentCentralMass } from "../../src/engine/functions/student-central-mass-math.ts";
import { testedRow } from "../../src/engine/functions/tested-coefficients-math.ts";

// The answer rounded once is within half a unit of the exact one.
const ROUNDED_ONCE = 0.5;
const SMALLEST_NORMAL = 2.2250738585072014e-308;
const P_COLUMN = 4;
const TWICE = 2;
const HALF = 0.5;
const BRUNNER_MUNZEL_SIZE = 72;
const CONOVER_SIZE = 148;
// One sample n − 1 zeros and a 2, the other n − 1 threes and a 1: a p far into the subnormals.
const ODD_FORMULAS = [
  "=BRUNNERMUNZEL.TEST(A1:A72,B1:B72)",
  "=INDEX(CONOVER.TEST(C1:C148,D1:D148),2,5)",
  "=F.TEST(E1:E4,F1:F3)",
  '=INDEX(GOLDFELDQUANDT.TEST(G1:G10,,,5,,"two-sided"),2,2)',
];
const F_TEST_FIRST = [-1e-105, 1e-105, 0, 0];
const F_TEST_SECOND = [-1, 1, 0];
const LARGE_D1 = 16000000;
const LARGE_D2 = 4000000;
// main's answers, normal, which a normal exponential must keep bit for bit.
const MAIN_FIRST_BINADE = {
  x: 0.9708530147461235,
  f: 3.3376107877478576e-308,
  reciprocalF: 3.3376107878013975e-308,
  mcnemarCounts: [0, 973462, 1026539, 0],
  mcnemarP: 2.709536786857328e-308,
};
// Past LARGE_DF the t's z, t(1 − 1/(4ν))/√(1 + t²/(2ν)), rounds to t here.
const HUGE_DF = 1e20;
// Where taking the ½ into the gamma's scale moves a normal answer by a unit.
const NORMAL_HALVED_TAIL = { z: 37.716, scale: 2 ** 64 };
const HUGE_SCALE_BETA: [number, number, number, number] = [0.4906, 4000000, 4000000, 2 ** 1000];
const GOLDFELD_QUANDT_Y = [-1, 1, 0, 0, 0, -1e-106, 1e-106, 0, 0, 0];
// A t whose two-sided p lies in [N, 2N), N the smallest normal double: half of it, the tail, is subnormal.
const NORMAL_BINADE_T: [number, number] = [4.1e102, 3];

type Row = Record<string, number>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && Object.values(value).every((entry) => typeof entry === "number");

function rowsOf(key: string): Row[] {
  const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/scaled-tail-once-reference.json", import.meta.url), "utf8"));
  const rows: unknown = typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, key) : undefined;
  assert.ok(Array.isArray(rows) && rows.length > 0 && rows.every(isRow), `${key} holds rows`);
  return rows.filter(isRow);
}

const field = (row: Row, key: string): number => {
  const value = row[key];
  assert.ok(value !== undefined, key);
  return value;
};

const assertRoundedOnce = (answer: unknown, row: Row): void => {
  assert.ok(typeof answer === "number", `${JSON.stringify(row)}: ${String(answer)}`);
  const units = answer / Number.MIN_VALUE;
  assert.ok(Math.abs(units - field(row, "units")) <= ROUNDED_ONCE, `${JSON.stringify(row)}: ${units} units`);
};

describe("a scaled probability rounded once against mpmath (#178)", () => {
  it("doubles a t tail before it is rounded: the t-test's, a coefficient table's, LINEST's inference and Dunnett's", () => {
    rowsOf("twoSidedT").forEach((row) => {
      const [t, df] = [field(row, "t"), field(row, "df")];
      assertRoundedOnce(doubledStudentTail(t, df), row);
      assertRoundedOnce(tTestProbability({ t, df }, TWICE), row);
      assertRoundedOnce(testedRow("x", t, 1, { df })[P_COLUMN], row);
      assertRoundedOnce(inference(t, 1, df)[1], row);
      assertRoundedOnce(dunnettTail(t, loadingsOf(1, [1]), df, "two-sided"), row);
    });
  });

  it("answers an odd count of the smallest double through each formula, which doubling a rounded tail never gives", () => {
    const repeated = (count: number, value: number, last: number): number[] => [...Array.from({ length: count - 1 }, () => value), last];
    const answers = valuesOf(ODD_FORMULAS, [
      repeated(BRUNNER_MUNZEL_SIZE, 0, 2),
      repeated(BRUNNER_MUNZEL_SIZE, 3, 1),
      repeated(CONOVER_SIZE, 0, 2),
      repeated(CONOVER_SIZE, 3, 1),
      F_TEST_FIRST,
      F_TEST_SECOND,
      GOLDFELD_QUANDT_Y,
    ]);
    answers.forEach((answer, at) => {
      assert.ok(typeof answer === "number" && answer < SMALLEST_NORMAL && (answer / Number.MIN_VALUE) % 2 === 1, `${ODD_FORMULAS[at]}: ${String(answer)}`);
    });
  });

  it("keeps a normal doubled t tail as the plain product, in the first normal binade too", () => {
    const [t, df] = NORMAL_BINADE_T;
    const answer = doubledStudentTail(t, df);
    assert.ok(answer >= SMALLEST_NORMAL && answer < TWICE * SMALLEST_NORMAL);
    assert.equal(answer, TWICE * studentUpperTail(t, df));
  });

  it("doubles the smaller F tail before it is rounded", () => {
    rowsOf("fTails").forEach((row) => assertRoundedOnce(fTwoSided(field(row, "x"), field(row, "d1"), field(row, "d2")), row));
  });

  it("doubles McNemar's exact binomial tail before it is rounded", () => {
    rowsOf("mcnemar").forEach((row) => {
      const smaller = field(row, "smaller");
      const counts = [0, smaller, field(row, "discordant") - smaller, 0];
      assertRoundedOnce(mcnemar(counts, { exact: true, correction: false }), row);
    });
  });
});

describe("twice a normal tail, rounded once where it is subnormal and main's where it is normal (#178)", () => {
  it("takes twice a normal tail into the gamma's scale, the t's tail past LARGE_DF", () => {
    rowsOf("doubledNormal").forEach((row) => assertRoundedOnce(normalUpperTail(field(row, "z"), TWICE), row));
  });

  it("doubles the t's tail past LARGE_DF once, where its z is the normal's", () => {
    rowsOf("doubledNormal").forEach((row) => assertRoundedOnce(doubledStudentTail(field(row, "z"), HUGE_DF), row));
  });

  it("keeps main's halved gamma where the halved tail is normal, at a large scale", () => {
    const { z, scale } = NORMAL_HALVED_TAIL;
    assert.equal(normalUpperTail(z, scale), 0.5 * regularizedGammaUpper(0.5, 0.5 * z * z, scale));
  });
});

describe("the large-shape expansion and the t mass, scaled (#178)", () => {
  it("keeps main's answers where the large-shape expansion's exponential is normal, in the first normal binade", () => {
    const { x, f, reciprocalF, mcnemarCounts, mcnemarP } = MAIN_FIRST_BINADE;
    assert.equal(fTwoSided(x, LARGE_D1, LARGE_D2), f);
    assert.equal(fTwoSided(1 / x, LARGE_D2, LARGE_D1), reciprocalF);
    assert.equal(mcnemar(mcnemarCounts, { exact: true, correction: false }), mcnemarP);
  });

  it("leaves a scale too large to raise further to the expansion as it was, finite", () => {
    const answer = betaCdf(...HUGE_SCALE_BETA);
    assert.ok(Number.isFinite(answer) && answer > 0 && answer < SMALLEST_NORMAL, String(answer));
  });

  it("halves the t mass's incomplete beta before it is rounded", () => {
    rowsOf("centralMass").forEach((row) => assertRoundedOnce(studentCentralMass(field(row, "t"), field(row, "df")), row));
  });
});

describe("scaledOnce", () => {
  const recorder = (answers: Record<number, number>) => {
    const scales: number[] = [];
    const compute = (scale: number): number => {
      scales.push(scale);
      return answers[scale] ?? Number.NaN;
    };
    return { scales, compute };
  };

  it("multiplies a normal answer whose product is normal, without asking again", () => {
    const { scales, compute } = recorder({ 1: 0.25 });
    assert.equal(scaledOnce(TWICE, compute), HALF);
    assert.deepEqual(scales, [1]);
  });

  it("takes a normal product as it stands, though the plain answer is subnormal", () => {
    const { scales, compute } = recorder({ 1: SMALLEST_NORMAL / TWICE });
    assert.equal(scaledOnce(TWICE, compute), SMALLEST_NORMAL);
    assert.deepEqual(scales, [1]);
  });

  it("asks for the scaled answer where the product is subnormal, or zero", () => {
    [Number.MIN_VALUE, 0, SMALLEST_NORMAL / 4].forEach((plain) => {
      const { scales, compute } = recorder({ 1: plain, 2: 3 * Number.MIN_VALUE });
      assert.equal(scaledOnce(TWICE, compute), 3 * Number.MIN_VALUE);
      assert.deepEqual(scales, [1, TWICE]);
    });
  });

  it("asks again where halving a normal answer would make it subnormal", () => {
    const { scales, compute } = recorder({ 1: SMALLEST_NORMAL, 0.5: Number.MIN_VALUE });
    assert.equal(scaledOnce(HALF, compute), Number.MIN_VALUE);
    assert.deepEqual(scales, [1, HALF]);
  });

  it("keeps a NaN answer without asking again", () => {
    const { scales, compute } = recorder({});
    assert.ok(Number.isNaN(scaledOnce(TWICE, compute)));
    assert.deepEqual(scales, [1]);
  });
});
