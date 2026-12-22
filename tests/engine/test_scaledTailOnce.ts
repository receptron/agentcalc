// A probability scaled by a power of 2 after its last rounding is rounded twice where it is subnormal (#178): a
// two-sided t p, twice the smaller F tail, McNemar's exact p and the t mass between 0 and a subnormal t. Checked against
// mpmath in units of the smallest double (tests/tools/generate_scaled_tail_once_reference.py), and the rule itself.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fTwoSided } from "../../src/engine/functions/distribution-families-math.ts";
import { studentTwoTail, tTestProbability } from "../../src/engine/functions/distribution-math.ts";
import { mcnemar } from "../../src/engine/functions/proportion-tests-math.ts";
import { scaledOnce } from "../../src/engine/functions/scaled-once-math.ts";
import { studentCentralMass } from "../../src/engine/functions/student-central-mass-math.ts";
import { testedRow } from "../../src/engine/functions/tested-coefficients-math.ts";

// The answer rounded once is within half a unit of the exact one.
const ROUNDED_ONCE = 0.5;
const SMALLEST_NORMAL = 2.2250738585072014e-308;
const P_COLUMN = 4;
const TWICE = 2;
const HALF = 0.5;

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
  it("takes a two-sided t p whole: P(|T| > t), the t-test's and a coefficient table's", () => {
    rowsOf("twoSidedT").forEach((row) => {
      const [t, df] = [field(row, "t"), field(row, "df")];
      assertRoundedOnce(studentTwoTail(t, df), row);
      assertRoundedOnce(tTestProbability({ t, df }, TWICE), row);
      assertRoundedOnce(testedRow("x", t, 1, { df })[P_COLUMN], row);
    });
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

  it("asks for the scaled answer where the plain one is subnormal, or zero", () => {
    [Number.MIN_VALUE, 0, SMALLEST_NORMAL / TWICE].forEach((plain) => {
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
