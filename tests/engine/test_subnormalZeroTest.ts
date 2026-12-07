// Excel's zero test reads a value from 0 up to below 2^-1026 as zero (SIGN, IF, NOT, AND, …) and no
// negative value as zero; AVERAGE's division flushes a subnormal mean; MOD refuses a subnormal divisor
// or remainder. Checked on the pure rules, on formulas, over generated values, and against Excel's
// recorded answers (tests/engine/fixtures/subnormal-rest-excel.json).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isSubnormal, testsAsZero, zeroTestedSign } from "../../src/engine/subnormalFlush.ts";
import { coerceToBoolean } from "../../src/engine/coerce-boolean.ts";
import { evaluateConditionValues } from "../../src/engine/condition.ts";
import { formatReadValue } from "../../src/engine/subnormalText.ts";
import { modulo } from "../../src/engine/excelModulo.ts";
import { computeAverage, computeSnappedAverage } from "../../src/engine/functions/statistical-math.ts";
import { DIV_ZERO_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

const SMALLEST_NORMAL = 2 ** -1022;
const ZERO_TEST_BELOW = 2 ** -1026;
const ULP = Number.MIN_VALUE;
const POSITIVE_ZEROISH = [ULP, Math.exp(-720), ZERO_TEST_BELOW - ULP];
const NOT_ZEROISH = [
  ZERO_TEST_BELOW,
  ZERO_TEST_BELOW + ULP,
  SMALLEST_NORMAL,
  1,
  Number.MAX_VALUE,
  Infinity,
  -ULP,
  -Math.exp(-720),
  -SMALLEST_NORMAL,
  -1,
  -Infinity,
];

describe("testsAsZero", () => {
  it("is true from 0, -0 included, up to below 2^-1026", () => {
    [0, -0, ...POSITIVE_ZEROISH].forEach((value) => assert.equal(testsAsZero(value), true, String(value)));
  });

  it("is false from 2^-1026 up, for every negative value, and for NaN", () => {
    [...NOT_ZEROISH, Number.NaN].forEach((value) => assert.equal(testsAsZero(value), false, String(value)));
  });
});

describe("isSubnormal", () => {
  it("is true below the smallest normal number, either sign, and false for 0, normals, NaN and the infinities", () => {
    [ULP, -ULP, SMALLEST_NORMAL - ULP, -(SMALLEST_NORMAL - ULP), ZERO_TEST_BELOW].forEach((value) => assert.equal(isSubnormal(value), true, String(value)));
    [0, -0, SMALLEST_NORMAL, -SMALLEST_NORMAL, 1, Number.NaN, Infinity, -Infinity].forEach((value) => assert.equal(isSubnormal(value), false, String(value)));
  });
});

describe("zeroTestedSign", () => {
  it("is 0 for a value that tests as zero, -0 included", () => {
    [0, -0, ...POSITIVE_ZEROISH].forEach((value) => assert.ok(Object.is(zeroTestedSign(value), 0), String(value)));
  });

  it("is 1 or -1 otherwise, and NaN for NaN", () => {
    [ZERO_TEST_BELOW, SMALLEST_NORMAL, 5, Infinity].forEach((value) => assert.equal(zeroTestedSign(value), 1, String(value)));
    [-ULP, -Math.exp(-720), -5, -Infinity].forEach((value) => assert.equal(zeroTestedSign(value), -1, String(value)));
    assert.ok(Number.isNaN(zeroTestedSign(Number.NaN)));
  });
});

describe("truthiness and number formats", () => {
  it("reads a value that tests as zero as FALSE, as a number or as its text", () => {
    POSITIVE_ZEROISH.forEach((value) => {
      assert.equal(coerceToBoolean(value), false, String(value));
      assert.equal(coerceToBoolean(String(value)), false, String(value));
      assert.equal(
        evaluateConditionValues("x", () => value),
        false,
        String(value),
      );
    });
  });

  it("reads 2^-1026 and every negative subnormal as TRUE", () => {
    [ZERO_TEST_BELOW, -ULP, -Math.exp(-720)].forEach((value) => {
      assert.equal(coerceToBoolean(value), true, String(value));
      assert.equal(
        evaluateConditionValues("x", () => value),
        true,
        String(value),
      );
    });
  });

  it("number formats read the same values as 0 and keep 0's sign", () => {
    POSITIVE_ZEROISH.forEach((value) => assert.ok(Object.is(formatReadValue(value), 0), String(value)));
    assert.ok(Object.is(formatReadValue(-0), -0));
    [ZERO_TEST_BELOW, -ULP].forEach((value) => assert.equal(formatReadValue(value), value));
  });
});

describe("modulo", () => {
  it("is #DIV/0! for a subnormal divisor of either sign", () => {
    [ULP, -ULP, Math.exp(-720), -(SMALLEST_NORMAL - ULP)].forEach((divisor) => assert.equal(modulo(1, divisor), DIV_ZERO_ERROR, String(divisor)));
  });

  it("is #NUM! for a subnormal remainder, a subnormal dividend's own included", () => {
    assert.equal(modulo(5e-308, 3e-308), NUM_ERROR);
    assert.equal(modulo(Math.exp(-720), 1), NUM_ERROR);
    assert.equal(modulo(-Math.exp(-720), -1), NUM_ERROR);
  });

  it("keeps a normal remainder, 0, and the sign rule", () => {
    assert.equal(modulo(9e-308, 3.3e-308), 9e-308 % 3.3e-308);
    assert.ok(Object.is(modulo(6, 3), 0));
    assert.equal(modulo(-3, 2), 1);
    assert.equal(modulo(1, 0), DIV_ZERO_ERROR);
  });
});

describe("AVERAGE's mean", () => {
  it("is 0 when subnormal, even for values all alike", () => {
    [computeAverage, computeSnappedAverage].forEach((average) => {
      assert.equal(average([Math.exp(-720), Math.exp(-720)]), 0);
      assert.equal(average([3e-308, 1e-308]), 0);
      assert.equal(average([-1e-310]), 0);
    });
  });

  it("keeps a normal mean and #DIV/0! for nothing", () => {
    [computeAverage, computeSnappedAverage].forEach((average) => {
      assert.equal(average([SMALLEST_NORMAL, SMALLEST_NORMAL]), SMALLEST_NORMAL);
      assert.equal(average([1, 2]), 1.5);
      assert.equal(average([]), DIV_ZERO_ERROR);
    });
  });
});

describe("a formula", () => {
  it("reads EXP(-720) as zero where Excel tests for zero, and compares it exactly", () => {
    assert.equal(formulaValue("=SIGN(EXP(-720))"), 0);
    assert.equal(formulaValue("=IF(EXP(-720),1,0)"), 0);
    assert.equal(formulaValue("=NOT(EXP(-720))"), true);
    assert.equal(formulaValue("=AND(EXP(-720))"), false);
    assert.equal(formulaValue("=IF(EXP(-720)<>0,1,0)"), 1);
    assert.equal(formulaValue("=SIGN(0-EXP(-720))"), -1);
  });

  it("flushes AVERAGE family means and refuses MOD's subnormals", () => {
    assert.equal(valueBelow([[Math.exp(-720), Math.exp(-720)]], "=AVERAGE(A1:B1)"), 0);
    assert.equal(valueBelow([[Math.exp(-720), Math.exp(-720)]], "=AVERAGEA(A1:B1)"), 0);
    assert.equal(valueBelow([[Math.exp(-720), Math.exp(-720)]], '=AVERAGEIFS(A1:B1,A1:B1,">0")'), 0);
    assert.equal(formulaValue("=MOD(1,EXP(-720))"), "#DIV/0!");
    assert.equal(formulaValue("=MOD(EXP(-720),1)"), "#NUM!");
  });
});

// Values that cross each boundary the rules name: 0, 2^-1026, the smallest normal number.
const BOUNDARIES = [0, -0, ULP, ZERO_TEST_BELOW - ULP, ZERO_TEST_BELOW, ZERO_TEST_BELOW + ULP, SMALLEST_NORMAL - ULP, SMALLEST_NORMAL, 1, Number.NaN, Infinity];
const GENERATED_COUNT = 4000;
const SEED = 20261207;

/** A seeded generator of values near the boundaries and across every binade, either sign. */
function generatedValues(count: number, seed: number): number[] {
  const state = { seed };
  const next = (): number => {
    state.seed = (state.seed * 1103515245 + 12345) % 2 ** 31;
    return state.seed / 2 ** 31;
  };
  const one = (): number => {
    const sign = next() < 0.5 ? -1 : 1;
    const pick = next();
    if (pick < 0.3) return sign * (BOUNDARIES[Math.floor(next() * BOUNDARIES.length)] ?? 0);
    if (pick < 0.6) return sign * next() * 2 * ZERO_TEST_BELOW;
    if (pick < 0.8) return sign * next() * SMALLEST_NORMAL;
    return sign * 2 ** (next() * 2100 - 1075);
  };
  return Array.from({ length: count }, one);
}

describe(`generated values (seed ${SEED})`, () => {
  const values = generatedValues(GENERATED_COUNT, SEED);

  it("truthiness and SIGN agree with the zero test", () => {
    values.forEach((value) => {
      if (Number.isNaN(value)) return;
      assert.equal(coerceToBoolean(value), !testsAsZero(value), String(value));
      assert.equal(zeroTestedSign(value), testsAsZero(value) ? 0 : Math.sign(value), String(value));
    });
  });

  it("MOD never answers a subnormal, and answers #DIV/0! exactly for a zero or subnormal divisor", () => {
    values.forEach((divisor, index) => {
      const value = values[(index + 1) % values.length] ?? 0;
      const remainder = modulo(value, divisor);
      assert.equal(remainder === DIV_ZERO_ERROR, divisor === 0 || isSubnormal(divisor), `${value},${divisor}`);
      if (typeof remainder === "number") assert.equal(isSubnormal(remainder), false, `${value},${divisor}`);
    });
  });

  it("AVERAGE never answers a subnormal", () => {
    values.forEach((value, index) => {
      const mean = computeSnappedAverage([value, values[(index + 1) % values.length] ?? 0]);
      if (typeof mean === "number") assert.equal(isSubnormal(mean), false, `${value}`);
    });
  });
});

describe("subnormal zero test, AVERAGE and MOD, against Excel's recorded answers", () => {
  recordedCases("subnormal-rest-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
