// META.ANALYSIS, which Excel and Google Sheets do not have. Checked against statsmodels' combine_effects (the
// fixture written by tests/tools/generate_meta_analysis_reference.py, with DL's negative τ² and I² taken as 0
// and PM's τ² the root of its equation), against the argument and error rules, at the edges of the double
// range, and over generated studies for what must hold: a change of scale moves the effects and τ² with
// it and leaves Q, p, I² and the shares alone, the order of the studies changes nothing, the shares add to
// 1, the random interval is no narrower than the fixed one, I² is (Q − df)/Q, and PM's τ² solves its
// equation. Generated cases print their seed; rerun one with META_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spilledBeside } from "./formulaAnswers.ts";
import { isClose, rowsOf } from "./scipyReference.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { MAX_DISTINCT_VARIANCES, metaAnalysis, type MetaMethod, type Study } from "../../src/engine/functions/meta-analysis-math.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, REF_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

interface MetaCase {
  effects: number[];
  variances: number[];
  method: MetaMethod;
  studies: number[][];
  fixed: number[];
  random: number[];
  q: number;
  df: number;
  pval: number;
  i2: number;
  tau2: number;
}

const isNumberList = (value: unknown): value is number[] => Array.isArray(value) && value.every((item) => typeof item === "number");
const isMethod = (value: unknown): value is MetaMethod => value === "dl" || value === "pm";
const NUMBER_FIELDS = ["q", "df", "pval", "i2", "tau2"] as const;
const LIST_FIELDS = ["effects", "variances", "fixed", "random"] as const;
const isCase = (value: unknown): value is MetaCase =>
  typeof value === "object" &&
  value !== null &&
  "method" in value &&
  isMethod(value.method) &&
  "studies" in value &&
  Array.isArray(value.studies) &&
  value.studies.every(isNumberList) &&
  LIST_FIELDS.every((field) => field in value && isNumberList(Reflect.get(value, field))) &&
  NUMBER_FIELDS.every((field) => field in value && typeof Reflect.get(value, field) === "number");

function fixtureCases(): MetaCase[] {
  const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/meta-analysis-reference.json", import.meta.url), "utf8"));
  const cases: unknown = typeof parsed === "object" && parsed !== null && "cases" in parsed ? parsed.cases : null;
  assert.ok(Array.isArray(cases) && cases.length > 0 && cases.every(isCase), "meta-analysis-reference.json holds cases");
  return cases.filter(isCase);
}

const HEADER = ["study", "effect", "lower", "upper", "weight_fixed", "weight_random"];
const FIXTURE_TOLERANCE = 1e-9;
// Values that can cancel to near 0 (an interval end, a mean, Q of equal effects) are compared with a floor
// this share of the case's own scale.
const FLOOR_SHARE = 1e-12;
const STATISTIC_ROWS = 5;
const P_FLOOR = 1e-300;

const studiesFrom = (effects: readonly number[], variances: readonly number[]): Study[] =>
  effects.map((effect, index) => ({ label: index + 1, effect, variance: variances[index] ?? Number.NaN }));

function tableOf(effects: readonly number[], variances: readonly number[], method: MetaMethod): CellValue[][] {
  const table = metaAnalysis(studiesFrom(effects, variances), method);
  assert.ok(Array.isArray(table), `${method} ${JSON.stringify(effects)} ${JSON.stringify(variances)}: ${String(table)}`);
  return table;
}

const formulaOf = (count: number, method: string, labels = ""): string => `=META.ANALYSIS(A1:A${count},B1:B${count},"${method}"${labels})`;

/** The scales a case's values live on: its effects with their intervals, and its variances. */
function scalesOf({ effects, variances }: MetaCase): { effect: number; variance: number } {
  const variance = Math.max(...variances);
  return { effect: Math.max(...effects.map(Math.abs)) + Math.sqrt(variance), variance };
}

function expectRow(actual: readonly CellValue[] | undefined, expected: readonly number[], floor: number, label: string): void {
  expected.forEach((value, column) =>
    assert.ok(isClose(actual?.[column + 1], value, FIXTURE_TOLERANCE, floor), `${label}[${column + 1}]: ${String(actual?.[column + 1])} vs ${value}`),
  );
}

function assertMatchesCase(table: readonly CellValue[][], reference: MetaCase): void {
  const label = `${reference.method} ${JSON.stringify(reference.effects)}`;
  const { effect, variance } = scalesOf(reference);
  const k = reference.effects.length;
  assert.deepEqual(table[0], HEADER, label);
  assert.equal(table.length, k + 3 + STATISTIC_ROWS, label);
  reference.studies.forEach((row, r) => {
    expectRow(table[r + 1]?.slice(0, 4), row.slice(0, 3), FLOOR_SHARE * effect, `${label} study ${r + 1}`);
    expectRow(["", ...(table[r + 1]?.slice(4) ?? [])], row.slice(3), FLOOR_SHARE, `${label} weights ${r + 1}`);
  });
  expectRow(table[k + 1], reference.fixed, FLOOR_SHARE * effect, `${label} fixed`);
  expectRow(table[k + 2], reference.random, FLOOR_SHARE * effect, `${label} random`);
  const statistics = [reference.q, reference.df, reference.pval, reference.i2, reference.tau2];
  // p is compared relatively down to scipy's own deepest tail, where it rounds to 0.
  const floors = [FLOOR_SHARE * k, 0, P_FLOOR, FLOOR_SHARE, FLOOR_SHARE * variance];
  statistics.forEach((value, s) => expectRow(table[k + 3 + s], [value], floors[s] ?? 0, `${label} ${String(table[k + 3 + s]?.[0])}`));
}

describe("META.ANALYSIS against statsmodels' combine_effects", () => {
  const cases = fixtureCases();

  it("matches the pinned tables through the rule", () => {
    cases.forEach((reference) => assertMatchesCase(tableOf(reference.effects, reference.variances, reference.method), reference));
  });

  it("matches them through a formula that spills, numbering the studies from 1", () => {
    cases.forEach((reference) => {
      const table = spilledBeside(formulaOf(reference.effects.length, reference.method), rowsOf([reference.effects, reference.variances]));
      assertMatchesCase(table, reference);
      assert.deepEqual(
        table.slice(1, reference.effects.length + 1).map((row) => row[0]),
        reference.effects.map((_, index) => index + 1),
      );
    });
  });

  it("covers a negative DerSimonian-Laird τ², equal effects, two studies and a dominant study", () => {
    const dl = cases.filter((reference) => reference.method === "dl");
    assert.ok(dl.some((reference) => reference.tau2 === 0 && reference.q > 0));
    assert.ok(dl.some((reference) => reference.q === 0));
    assert.ok(dl.some((reference) => reference.effects.length === 2));
    assert.ok(cases.some((reference) => reference.studies.some((row) => (row[3] ?? 0) > 1 - 1e-5)));
  });
});

const EFFECTS = [-0.89, -1.59, -1.35, -1.44, -0.22];
const VARIANCES = [0.36, 0.19, 0.42, 0.02, 0.05];
const LABELS = ["Ann", "Bo", "Cy", "Di", "Ed"];
const spill = (formula: string, columns: readonly (readonly (number | string)[])[] = [EFFECTS, VARIANCES, LABELS]): CellValue[][] =>
  spilledBeside(formula, rowsOf(columns));
const answer = (formula: string, columns?: readonly (readonly (number | string)[])[]): CellValue => spill(formula, columns)[0]?.[0] ?? "";

describe("META.ANALYSIS arguments", () => {
  it('takes "dl" by default, a method in any case, and an empty method before labels', () => {
    const dl = spill("=META.ANALYSIS(A1:A5,B1:B5)");
    assert.deepEqual(spill('=META.ANALYSIS(A1:A5,B1:B5,"DL")'), dl);
    assert.deepEqual(spill('=META.ANALYSIS(A1:A5,B1:B5,"Pm")'), spill('=META.ANALYSIS(A1:A5,B1:B5,"pm")'));
    assert.notDeepEqual(spill('=META.ANALYSIS(A1:A5,B1:B5,"pm")'), dl);
    const labelled = spill("=META.ANALYSIS(A1:A5,B1:B5,,C1:C5)");
    assert.deepEqual(
      labelled.slice(1, 6).map((row) => row[0]),
      LABELS,
    );
    assert.deepEqual(
      labelled.map((row) => row.slice(1)),
      dl.map((row) => row.slice(1)),
    );
  });

  it("leaves out a row whose effect or variance is not a number, its label with it", () => {
    const columns = [[-0.89, "", -1.35, "n/a", -0.22], [0.36, 0.19, 0.42, 0.02, ""], LABELS];
    const table = spill("=META.ANALYSIS(A1:A5,B1:B5,,C1:C5)", columns);
    assert.deepEqual(
      table.slice(1, 3).map((row) => row[0]),
      ["Ann", "Cy"],
    );
    assert.deepEqual(
      table.slice(1),
      spill("=META.ANALYSIS(A1:A2,B1:B2,,C1:C2)", [
        [-0.89, -1.35],
        [0.36, 0.42],
        ["Ann", "Cy"],
      ]).slice(1),
    );
  });
});

describe("META.ANALYSIS errors", () => {
  it("answers #VALUE! for tables of different shapes or an unknown method", () => {
    assert.equal(answer("=META.ANALYSIS(A1:A5,B1:B4)"), VALUE_ERROR.code);
    assert.equal(answer("=META.ANALYSIS(A1:A5,B1:B5,,C1:C4)"), VALUE_ERROR.code);
    assert.equal(answer('=META.ANALYSIS(A1:A5,B1:B5,"reml")'), VALUE_ERROR.code);
    assert.equal(answer("=META.ANALYSIS(A1:A5,B1:B5,1)"), VALUE_ERROR.code);
  });

  it("answers the first error cell in the effects, the variances or the labels", () => {
    assert.equal(
      answer("=META.ANALYSIS(A1:A2,B1:B2)", [
        ["#N/A", 1],
        [0.1, 0.2],
      ]),
      "#N/A",
    );
    assert.equal(
      answer("=META.ANALYSIS(A1:A2,B1:B2)", [
        [1, 2],
        [0.1, "#DIV/0!"],
      ]),
      "#DIV/0!",
    );
    assert.equal(
      answer("=META.ANALYSIS(A1:A2,B1:B2,,C1:C2)", [
        [1, 2],
        [0.1, 0.2],
        ["a", "=NA()"],
      ]),
      "#N/A",
    );
    assert.equal(
      answer("=META.ANALYSIS(NA(),B1:B2)", [
        [1, 2],
        [0.1, 0.2],
      ]),
      "#N/A",
    );
  });
});

describe("META.ANALYSIS studies it cannot pool", () => {
  it("answers #NUM! for a variance at or below 0, and #DIV/0! for fewer than two studies", () => {
    assert.equal(
      answer("=META.ANALYSIS(A1:A3,B1:B3)", [
        [1, 2, 3],
        [0.1, 0, 0.2],
      ]),
      NUM_ERROR.code,
    );
    assert.equal(
      answer("=META.ANALYSIS(A1:A3,B1:B3)", [
        [1, 2, 3],
        [0.1, -1, 0.2],
      ]),
      NUM_ERROR.code,
    );
    assert.equal(answer("=META.ANALYSIS(A1:A1,B1:B1)", [[1], [0.1]]), DIV_ZERO_ERROR.code);
    assert.equal(
      answer("=META.ANALYSIS(A1:A2,B1:B2)", [
        ["x", 2],
        [0.1, ""],
      ]),
      DIV_ZERO_ERROR.code,
    );
    assert.equal(metaAnalysis([{ label: 1, effect: 1, variance: 0 }], "dl"), NUM_ERROR);
  });
});

const k = (table: readonly CellValue[][]): number => table.length - 3 - STATISTIC_ROWS;
const statistic = (table: readonly CellValue[][], name: string): CellValue => table.find((row) => row[0] === name)?.[1] ?? "";
const pooledRow = (table: readonly CellValue[][], name: "fixed" | "random"): CellValue[] => table.find((row) => row[0] === name) ?? [];

describe("META.ANALYSIS at the edges of the double range", () => {
  it("weighs a subnormal variance without overflow, its study taking all of the fixed weight", () => {
    const table = tableOf([1, 2, 3], [5e-324, 1, 4], "dl");
    assert.deepEqual(pooledRow(table, "fixed").slice(0, 2), ["fixed", 1]);
    assert.equal(table[1]?.[4], 1);
    assert.ok(table.slice(1, 4).every((row) => typeof row[5] === "number" && Number.isFinite(row[5])));
  });

  it("gives DerSimonian-Laird's τ² for a study weighing 1e300 times the next", () => {
    // w = 1e300, 1, 0.25: ȳ is 1 to within 1e-299, Q = 9² + 29²/4, Σw − Σw²/Σw = 2(1e300·1.25 + 0.25)/Σw = 2.5.
    const table = tableOf([1, 10, 30], [1e-300, 1, 4], "dl");
    assert.ok(isClose(statistic(table, "Q"), 291.25, FIXTURE_TOLERANCE));
    assert.ok(isClose(statistic(table, "tau2"), 289.25 / 2.5, FIXTURE_TOLERANCE));
  });

  it("pools effects near the largest number, and squares of deviations past it, without overflow", () => {
    const big = 1.5e308;
    assert.ok(isClose(pooledRow(tableOf([big, -big, big], [1, 1, 1], "dl"), "fixed")[1], big / 3, FIXTURE_TOLERANCE));
    // ȳ = 1e200/3, so the deviations over √1e300 are 2e50/3, −4e50/3 and 2e50/3.
    const table = tableOf([1e200, -1e200, 1e200], [1e300, 1e300, 1e300], "pm");
    assert.ok(isClose(statistic(table, "Q"), (8 / 3) * 1e100, FIXTURE_TOLERANCE));
    // PM's τ² is about Σ(yᵢ − ȳ)²/(k − 1) = 4e400/3, past the largest number.
    assert.equal(statistic(table, "tau2"), NUM_ERROR);
  });

  it("finds PM's τ² for variances far below the effects' spread, where its root lies a hair below Σ(y − ȳ)²/(k − 1)", () => {
    // Two studies: Q = (y₁ − y₂)²/(v₁ + v₂ + 2τ²) is 1 at τ² = ((y₁ − y₂)² − v₁ − v₂)/2.
    const effects = [-0.12863096175715327, 0.8511799490079284];
    const variances = [2.562162806481961e-20, 5.485484710662981e-18];
    const expected = ((effects[0] ?? 0) - (effects[1] ?? 0)) ** 2 / 2 - ((variances[0] ?? 0) + (variances[1] ?? 0)) / 2;
    assert.ok(isClose(statistic(tableOf(effects, variances, "pm"), "tau2"), expected, FIXTURE_TOLERANCE));
  });

  it("gives the pooled effect, Q exactly 0, I² 0 and τ² 0 for effects that never vary, the random rows the fixed ones", () => {
    // Shares of these variances times 0.1, summed, come to 0.10000000000000002.
    const variances = [1.5337473901361227, 0.15903618022799493, 1.835881415978074, 1.1174214959517121, 1.2532496678084135];
    (["dl", "pm"] as const).forEach((method) => {
      const table = tableOf(
        Array.from(variances, () => 0.1),
        variances,
        method,
      );
      assert.equal(pooledRow(table, "fixed")[1], 0.1);
      assert.equal(statistic(table, "Q"), 0);
      assert.equal(statistic(table, "I2 (%)"), 0);
      assert.equal(statistic(table, "tau2"), 0);
      assert.deepEqual(pooledRow(table, "random").slice(1, 4), pooledRow(table, "fixed").slice(1, 4));
    });
  });
});

describe("META.ANALYSIS past the largest number", () => {
  it("answers #NUM! only in the cells whose values pass the largest number", () => {
    const table = tableOf([1.7e308, -1.7e308], [1e-300, 1e-300], "dl");
    assert.equal(statistic(table, "Q"), NUM_ERROR);
    assert.equal(statistic(table, "pval"), 0);
    assert.equal(statistic(table, "I2 (%)"), 100);
    assert.equal(statistic(table, "tau2"), NUM_ERROR);
    assert.deepEqual(pooledRow(table, "random").slice(1, 4), [NUM_ERROR, NUM_ERROR, NUM_ERROR]);
    assert.equal(pooledRow(table, "fixed")[1], 0);
  });

  it("gives τ² and the random rows where only Q passes the largest number", () => {
    // Q = (1e100)²/2e-300 = 5e499; two studies' τ² = ((y₁ − y₂)² − v₁ − v₂)/2 = 5e199, so the random standard
    // error is √((v + τ²)/2) = 5e99.
    (["dl", "pm"] as const).forEach((method) => {
      const table = tableOf([-5e99, 5e99], [1e-300, 1e-300], method);
      assert.equal(statistic(table, "Q"), NUM_ERROR);
      assert.equal(statistic(table, "pval"), 0);
      assert.ok(isClose(statistic(table, "tau2"), 5e199, FIXTURE_TOLERANCE), method);
      const [, mean, lower] = pooledRow(table, "random");
      assert.equal(mean, 0);
      assert.ok(isClose(-Number(lower), 1.9599639845400545 * 5e99, FIXTURE_TOLERANCE), method);
    });
  });
});

describe("META.ANALYSIS where rounding a step early would show", () => {
  it("centres on the heaviest study, so a light far study first does not cancel it away", () => {
    // Weights 5e-41 and 1: ȳ = 1 + 5e-21, Q = (1e20 − ȳ)²/2e40 = 0.5, so τ² is 0.
    [
      [
        [1e20, 1],
        [2e40, 1],
      ],
      [
        [1, 1e20],
        [1, 2e40],
      ],
    ].forEach(([effects = [], variances = []]) => {
      const table = tableOf(effects, variances, "dl");
      assert.equal(pooledRow(table, "fixed")[1], 1);
      assert.ok(isClose(statistic(table, "Q"), 0.5, FIXTURE_TOLERANCE));
      assert.equal(statistic(table, "tau2"), 0);
    });
  });

  it("takes residuals from the mean unrounded, which lies between two doubles", () => {
    // ȳ = 1e16 + 1, not a double: the residuals are ∓1, Q = 2, I² = 50%, and τ² = (4 − 2)/2 = 1 either way.
    (["dl", "pm"] as const).forEach((method) => {
      const table = tableOf([1e16, 1e16 + 2], [1, 1], method);
      assert.equal(statistic(table, "Q"), 2);
      assert.equal(statistic(table, "I2 (%)"), 50);
      assert.ok(isClose(statistic(table, "tau2"), 1, FIXTURE_TOLERANCE), method);
    });
  });

  it("finds PM's root where the effects' spread puts its bound far above it", () => {
    // The third study's weight is 1e-80, so Q ≈ 16/(2 + 2τ²), which is 2 at τ² = 3.
    assert.ok(isClose(statistic(tableOf([0, 4, 1e30], [1, 1, 1e80], "pm"), "tau2"), 3, FIXTURE_TOLERANCE));
  });

  it("keeps PM's bound and the raised variances finite where their sums pass the largest number", () => {
    // Two studies: τ² = ((y₁ − y₂)² − v₁ − v₂)/2.
    assert.ok(isClose(statistic(tableOf([0, 1.5e154], [1e307, 1e307], "pm"), "tau2"), 1.5e154 * (1.5e154 / 2) - 1e307, FIXTURE_TOLERANCE));
    (["dl", "pm"] as const).forEach((method) => {
      // Q = 2 and τ² = 1e308: each raised variance is 2e308, past the largest number, yet the random shares are
      // ½ each, the mean 0 and its standard error √(2e308/2) = 1e154.
      const table = tableOf([-1e154, 1e154], [1e308, 1e308], method);
      assert.ok(isClose(statistic(table, "tau2"), 1e308, FIXTURE_TOLERANCE), method);
      assert.deepEqual([table[1]?.[5], table[2]?.[5]], [0.5, 0.5]);
      const [, mean, lower] = pooledRow(table, "random");
      assert.equal(mean, 0);
      assert.ok(isClose(-Number(lower) / 1e154, 1.9599639845400545, FIXTURE_TOLERANCE), method);
    });
  });

  it("rounds the standard error and DL's τ² once, so subnormal variances keep their digits", () => {
    const fixed = pooledRow(tableOf([0, 0], [5e-324, 5e-324], "dl"), "fixed");
    assert.ok(isClose(-Number(fixed[2]) / 1.9599639845400545, Math.sqrt((5e-324 * 2 ** 60) / 2) / 2 ** 30, FIXTURE_TOLERANCE));
    // Equal weights: Σw − Σw²/Σw = 2w, so τ² = (Q − 2)·v/2 = Σ(yᵢ − ȳ)²/2 − v.
    assert.ok(isClose(statistic(tableOf([0, 0, 1e-10], [5e-324, 5e-324, 5e-324], "dl"), "tau2"), (6 * (1e-10 / 3) ** 2) / 2, FIXTURE_TOLERANCE));
  });

  it("keeps every study in the mean however the effects cancel", () => {
    // (1e20 − 1e20 + 3)/3 = 1, where 3 − 1e20 rounds to −1e20.
    const fixed = pooledRow(tableOf([1e20, -1e20, 3], [1, 1, 1], "dl"), "fixed");
    assert.equal(fixed[1], 1);
    assert.ok(isClose(fixed[2], 1 - 1.9599639845400545 * Math.sqrt(1 / 3), FIXTURE_TOLERANCE));
    // The second weight, 1e-302, is below the smallest double beside the first's 1e50, yet its 1e-202 counts.
    assert.ok(isClose(pooledRow(tableOf([0, 1e150], [1e-50, 1e302], "dl"), "fixed")[1], 1e-202, FIXTURE_TOLERANCE));
  });

  it("finds PM's root where rounding would make its equation 0 far below it", () => {
    // L = 2^60, effects −1, 1, −1, 1, 2L, variances 1, 1, 1, 1, L²: the root, by mpmath at 80 digits, is
    // 1.0312043428088987e18, and the equation at 2^56 is 5.5e-17, not 0.
    const big = 2 ** 60;
    const table = tableOf([-1, 1, -1, 1, 2 * big], [1, 1, 1, 1, big * big], "pm");
    assert.ok(isClose(statistic(table, "tau2"), 1.0312043428088987e18, FIXTURE_TOLERANCE));
  });

  it("ends PM's search on a subnormal root, the nearer of two adjacent doubles", () => {
    // Two studies: ((4e-162)² − 2·5e-324)/2 ≈ 3.06e-324, nearer 5e-324 than 0; DL's closed form is the same.
    (["dl", "pm"] as const).forEach((method) => assert.equal(statistic(tableOf([0, 4e-162], [5e-324, 5e-324], method), "tau2"), Number.MIN_VALUE, method));
  });
});

describe("META.ANALYSIS with exact sums", () => {
  it("finds PM's τ² where a raised variance's change is far below its weight's", () => {
    // L = 2^500, effects −1, L, variances 1, L²: two studies' closed form gives τ² = ((L + 1)² − 1 − L²)/2 = L.
    const big = 2 ** 500;
    (["dl", "pm"] as const).forEach((method) => assert.equal(statistic(tableOf([-1, big], [1, big * big], method), "tau2"), big, method));
  });

  it("gives a mean of exactly 0 where the weighted effects cancel exactly", () => {
    // V = 2^1000, effects V, −3V, variances V, 3V: Σw·y = 1 − 1 = 0, and 1/Σw = 3V/4.
    const unit = 2 ** 1000;
    const fixed = pooledRow(tableOf([unit, -3 * unit], [unit, 3 * unit], "dl"), "fixed");
    assert.equal(fixed[1], 0);
    assert.ok(isClose(fixed[3], 1.9599639845400545 * Math.sqrt(0.75) * 2 ** 500, FIXTURE_TOLERANCE));
  });

  it("rounds PM's subnormal root to the nearer double by the equation's sign at the midpoint", () => {
    // Exactly τ² = 217/512 of the least double, nearer 0 than it: both methods answer 0.
    (["dl", "pm"] as const).forEach((method) =>
      assert.equal(statistic(tableOf([0, 1.6875 * 2 ** -537], [Number.MIN_VALUE, Number.MIN_VALUE], method), "tau2"), 0, method),
    );
  });

  it("pools at DL's τ² finer than the double shown", () => {
    // τ² is 33/128 of the least double, shown as 0, yet the first study's random share is 289/450, not 2/3.
    const table = tableOf([0, 1.875 * 2 ** -537], [Number.MIN_VALUE, 2 * Number.MIN_VALUE], "dl");
    assert.equal(statistic(table, "tau2"), 0);
    assert.deepEqual([table[1]?.[4], table[1]?.[5]], [2 / 3, 289 / 450]);
  });

  it("forms each interval end from the unrounded mean, rounding it once", () => {
    // The mean is 1e16 + 1, halfway between two doubles; its ends ∓0.69 round to 1e16 and 1e16 + 2.
    assert.deepEqual(pooledRow(tableOf([1e16, 1e16 + 2], [0.25, 0.25], "dl"), "fixed").slice(1, 4), [1e16, 1e16, 1e16 + 2]);
  });
});

describe("META.ANALYSIS's searches and roundings, decided by exact signs", () => {
  it("finds PM's root where its equation at 0 underflows a double", () => {
    // Two studies: τ² = ((y₁ − y₂)² − v₁ − v₂)/2 = 2^−101 + 2^−1201, nearest 2^−101.
    assert.equal(statistic(tableOf([-(2 ** -600), 2 ** 500], [2 ** -100, 2 ** 1000], "pm"), "tau2"), 2 ** -101);
  });

  it("finds PM's root where the bracket and the equation are both tiny", () => {
    // a = (4/3)·2^−600: τ² = ((1 + a)² − 2^−700 − 1)/2 = a + a²/2 − 2^−701, nearest a.
    const a = (4 / 3) * 2 ** -600;
    assert.equal(statistic(tableOf([-a, 1], [2 ** -700, 1], "pm"), "tau2"), a);
  });

  it("pools the random rows at DL's exact τ², keeping a cancellation", () => {
    assert.equal(pooledRow(tableOf([-(2 ** 150), 2 ** 300], [1, 2 ** 600], "dl"), "random")[1], -0.5);
  });

  it("rounds an interval end exactly halfway between two doubles to the even one", () => {
    // Nine unit variances: se = 1/3, mean = 1e16 + 3 − z/3, so the upper end is 1e16 + 3, which ties to 1e16 + 4.
    const z = 1.9599639845400545;
    const fixed = pooledRow(tableOf([9e16, 27, -z, -z, -z, 0, 0, 0, 0], [1, 1, 1, 1, 1, 1, 1, 1, 1], "dl"), "fixed");
    assert.deepEqual(fixed.slice(1, 4), [1e16 + 2, 1e16 + 2, 1e16 + 4]);
  });
});

describe("META.ANALYSIS at a halfway point and at the largest number", () => {
  const z = 1.9599639845400545;

  it("spills a zero as +0, never −0", () => {
    // DL's τ² is 1/3 and the random mean exactly 0; its bracket's lower bound rounds to −0.
    assert.ok(Object.is(pooledRow(tableOf([-1, 1, -1, 1], [1, 1, 1, 1], "dl"), "random")[1], 0));
    // The mirrored subnormal tie's lower end, −m/2, rounds to −0.
    assert.ok(Object.is(pooledRow(tableOf([2 * z, -Number.MIN_VALUE], [2, 2], "dl"), "fixed")[2], 0));
  });

  it("rounds a subnormal interval end halfway to the even double, 0", () => {
    // Mean −z + m/2 and se 1: the upper end is m/2, halfway between 0 and m; its mirror's lower end is −m/2.
    const m = Number.MIN_VALUE;
    assert.ok(pooledRow(tableOf([-2 * z, m], [2, 2], "dl"), "fixed")[3] === 0);
    assert.ok(pooledRow(tableOf([2 * z, -m], [2, 2], "dl"), "fixed")[2] === 0);
  });

  it("takes the critical value as statsmodels does, so an end on 0 is 0", () => {
    // Two effects z with variances 2: se is 1, so the fixed lower end is z − z, exactly 0.
    assert.equal(pooledRow(tableOf([z, z], [2, 2], "dl"), "fixed")[2], 0);
    assert.equal(pooledRow(tableOf([z * 2 ** 500, z * 2 ** 500], [2 ** 1001, 2 ** 1001], "dl"), "fixed")[2], 0);
  });

  it("rounds Q and τ² just past the largest double back to it, as a double rounds, for DL and PM alike", () => {
    // Q = 2^1024/(1 + 2^−53), within half a step of the largest double.
    assert.equal(statistic(tableOf([0, 2 ** 512], [1, 2 ** -53], "dl"), "Q"), Number.MAX_VALUE);
    // a = 2^512 − 2^459, v = 2^1024 − 3·2^971: τ² = ((2a)² − 2v)/2 is the largest double plus 2^919.
    const [a, v] = [2 ** 512 - 2 ** 459, Number.MAX_VALUE - 2 ** 972];
    (["dl", "pm"] as const).forEach((method) => assert.equal(statistic(tableOf([-a, a], [v, v], method), "tau2"), Number.MAX_VALUE, method));
  });
});

describe("META.ANALYSIS's argument order", () => {
  it("answers an error in effects or variances before an unknown method, and a method's before a label's", () => {
    assert.equal(answer('=META.ANALYSIS(A1:A5,B1:B5,"bad")', [["=NA()", ...EFFECTS.slice(1)], VARIANCES, LABELS]), NA_ERROR.code);
    assert.equal(answer('=META.ANALYSIS(A1:A5,B1:B5,"bad")', [EFFECTS, [...VARIANCES.slice(0, 4), "=1/0"], LABELS]), DIV_ZERO_ERROR.code);
    // A scalar that fails answers in its place, after an error cell in an earlier table.
    assert.equal(answer("=META.ANALYSIS(A1:A1,1/0)", [["=NA()"], [1], ["x"]]), NA_ERROR.code);
    assert.equal(answer("=META.ANALYSIS(A1:A1,1/0)", [[1], [1], ["x"]]), DIV_ZERO_ERROR.code);
    assert.equal(
      answer("=META.ANALYSIS(A1:A2,1/0)", [
        [1, "=NA()"],
        [1, 1],
        ["x", "y"],
      ]),
      NA_ERROR.code,
    );
    assert.equal(
      answer("=META.ANALYSIS(NA(),B1:B2)", [
        [1, 2],
        [1, 1],
        ["x", "y"],
      ]),
      NA_ERROR.code,
    );
    assert.equal(answer("=META.ANALYSIS(A1:A1,UNIQUE(1/0))", [["=NA()"], [1], ["x"]]), NA_ERROR.code);
    assert.equal(answer("=META.ANALYSIS(A1:A1,UNIQUE(1/0))", [[1], [1], ["x"]]), DIV_ZERO_ERROR.code);
    assert.equal(answer('=META.ANALYSIS(A1:A5,B1:B5,"bad",C1:C5)', [EFFECTS, VARIANCES, ["=NA()", ...LABELS.slice(1)]]), VALUE_ERROR.code);
  });
});

describe("META.ANALYSIS's missing sheets, blank labels and size", () => {
  it("fails the whole formula on a sheet that does not exist, ahead of any error cell", () => {
    assert.equal(
      answer("=META.ANALYSIS(A1:A2,Missing!B1:B2)", [
        ["=NA()", 1],
        [1, 1],
        ["x", "y"],
      ]),
      REF_ERROR.code,
    );
    assert.equal(
      answer("=META.ANALYSIS(NA(),Missing!B1:B2)", [
        [1, 2],
        [1, 1],
        ["x", "y"],
      ]),
      REF_ERROR.code,
    );
    assert.equal(
      answer('=META.ANALYSIS(A1:A2,B1:B2,"dl",Missing!C1:C2)', [
        ["=NA()", 1],
        [1, 1],
        ["x", "y"],
      ]),
      REF_ERROR.code,
    );
  });

  it("keeps a label that spells an error as text, and answers a label that is one", () => {
    const columns = [
      [1, 2],
      [1, 1],
      ['="#N/A"', "B"],
    ];
    assert.equal(spill('=META.ANALYSIS(A1:A2,B1:B2,,{"#N/A";"B"})', columns)[1]?.[0], "#N/A");
    assert.equal(spill("=META.ANALYSIS(A1:A2,B1:B2,,C1:C2)", columns)[1]?.[0], "#N/A");
    assert.equal(
      answer("=META.ANALYSIS(A1:A2,B1:B2,,C1:C2)", [
        [1, 2],
        [1, 1],
        ["=NA()", "B"],
      ]),
      NA_ERROR.code,
    );
  });

  it("spills a blank label blank and a label of 0 as 0", () => {
    const table = spill("=META.ANALYSIS(A1:A5,B1:B5,,C1:C5)", [EFFECTS, VARIANCES, ["", 0, "Cy", "Di", "Ed"]]);
    assert.deepEqual(
      table.slice(1, 3).map((row) => row[0]),
      ["", 0],
    );
  });

  it("answers #NUM! past the most distinct variances, and pools at the most", () => {
    const studiesWith = (count: number): Study[] => Array.from({ length: count }, (_, index) => ({ label: index + 1, effect: index % 2, variance: 1 + index }));
    assert.equal(metaAnalysis(studiesWith(MAX_DISTINCT_VARIANCES + 1), "dl"), NUM_ERROR);
    assert.ok(Array.isArray(metaAnalysis(studiesWith(MAX_DISTINCT_VARIANCES), "dl")));
    const equal = Array.from({ length: MAX_DISTINCT_VARIANCES + 1 }, (_, index) => ({ label: index + 1, effect: index % 2, variance: 1 }));
    assert.ok(Array.isArray(metaAnalysis(equal, "dl")));
  });
});

const baseSeed = Number(process.env["META_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 40;
const MAX_STUDIES = 12;
const POWERS = [-40, -8, 0, 8, 40];
const PROPERTY_TOLERANCE = 1e-9;

function studiesOf(random: Random): { effects: number[]; variances: number[] } {
  const count = 2 + Math.floor(random() * (MAX_STUDIES - 1));
  const spread = pick(random, [0, 0.3, 1, 3]);
  const effects = Array.from({ length: count }, () => random() * 2 - 1 + spread * (random() * 2 - 1));
  const variances = Array.from({ length: count }, () => Math.exp((random() * 2 - 1) * 3) / 10);
  return { effects, variances };
}

const numberAt = (table: readonly CellValue[][], row: number, column: number): number => {
  const value = table[row]?.[column];
  assert.equal(typeof value, "number", `[${row},${column}] ${String(value)}`);
  return Number(value);
};

describe(`generated studies (seed ${baseSeed}; rerun with META_SEED=${baseSeed})`, () => {
  it("a change of scale moves the effects and τ² with it and leaves Q, p, I² and the shares alone", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const { effects, variances } = studiesOf(random);
      const method = pick(random, ["dl", "pm"] as const);
      const scale = 2 ** pick(random, POWERS);
      const table = tableOf(effects, variances, method);
      const scaled = tableOf(
        effects.map((effect) => effect * scale),
        variances.map((variance) => variance * scale * scale),
        method,
      );
      const n = k(table);
      table.forEach((row, r) =>
        row.forEach((cell, c) => {
          if (typeof cell !== "number") return;
          const isEffect = c >= 1 && c <= 3 && r <= n + 2;
          const factor = isEffect ? scale : row[0] === "tau2" ? scale * scale : 1;
          assert.ok(
            isClose(scaled[r]?.[c], cell * factor, PROPERTY_TOLERANCE, 1e-12 * factor),
            `seed ${baseSeed} [${r},${c}] ${String(scaled[r]?.[c])} vs ${cell * factor}`,
          );
        }),
      );
    });
  });

  it("the order of the studies changes no pooled value", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const { effects, variances } = studiesOf(random);
      const method = pick(random, ["dl", "pm"] as const);
      const order = effects.map((_, index) => ({ index, key: random() })).toSorted((left, right) => left.key - right.key);
      const table = tableOf(effects, variances, method);
      const shuffled = tableOf(
        order.map(({ index }) => effects[index] ?? 0),
        order.map(({ index }) => variances[index] ?? 1),
        method,
      );
      const n = k(table);
      table.slice(n + 1).forEach((row, r) =>
        row.forEach((cell, c) => {
          if (typeof cell === "number") assert.ok(isClose(shuffled[n + 1 + r]?.[c], cell, PROPERTY_TOLERANCE, 1e-12), `seed ${baseSeed} [${n + 1 + r},${c}]`);
        }),
      );
    });
  });
});

describe(`generated studies, what each table holds (seed ${baseSeed}; rerun with META_SEED=${baseSeed})`, () => {
  it("the shares add to 1, the random interval holds the fixed one's width, and I² is (Q − df)/Q", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const { effects, variances } = studiesOf(random);
      const table = tableOf(effects, variances, pick(random, ["dl", "pm"] as const));
      const n = k(table);
      [4, 5].forEach((column) => {
        const total = Array.from({ length: n }, (_, r) => numberAt(table, r + 1, column)).reduce((sum, share) => sum + share, 0);
        assert.ok(Math.abs(total - 1) < 1e-12, `seed ${baseSeed} shares ${total}`);
      });
      const width = (row: number): number => numberAt(table, row, 3) - numberAt(table, row, 2);
      assert.ok(width(n + 2) >= width(n + 1) * (1 - 1e-12), `seed ${baseSeed}`);
      const q = Number(statistic(table, "Q"));
      const df = n - 1;
      assert.ok(isClose(statistic(table, "I2 (%)"), q > df ? (1 - df / q) * 100 : 0, PROPERTY_TOLERANCE, 1e-12));
      assert.ok(Number(statistic(table, "tau2")) >= 0);
    });
  });

  it("PM's τ² solves its equation, Q with the variances raised by it equal to df, or is 0 when Q is at most df", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const { effects, variances } = studiesOf(random);
      const table = tableOf(effects, variances, "pm");
      const tau2 = Number(statistic(table, "tau2"));
      const df = effects.length - 1;
      if (tau2 === 0) {
        // Q from the doubles directly, not the engine's exact sums, so an understated Q is caught.
        assert.ok(directQ(effects, variances, 0) <= df * (1 + 1e-10), `seed ${baseSeed}`);
        return;
      }
      const q = directQ(effects, variances, tau2);
      assert.ok(Math.abs(q - df) <= 1e-10 * df, `seed ${baseSeed} Q ${q} df ${df}`);
    });
  });

  it("two studies' τ² is PM's closed form, max(0, ((y₁ − y₂)² − v₁ − v₂)/2), and DL's the same", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const { effects, variances } = studiesOf(random);
      const [y1 = 0, y2 = 0] = effects;
      const [v1 = 1, v2 = 1] = variances;
      const expected = Math.max(0, ((y1 - y2) ** 2 - v1 - v2) / 2);
      (["dl", "pm"] as const).forEach((method) =>
        assert.ok(isClose(statistic(tableOf([y1, y2], [v1, v2], method), "tau2"), expected, PROPERTY_TOLERANCE, 1e-15), `seed ${baseSeed} ${method}`),
      );
    });
  });
});

/** Q with every variance raised by τ², straight from its definition: weights 1/(v + τ²), their weighted mean,
 *  Σw(y − ȳ)². The generated studies are far from the double range's edges, where this is accurate. */
function directQ(effects: readonly number[], variances: readonly number[], tau2: number): number {
  const weights = variances.map((variance) => 1 / (variance + tau2));
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
  const mean = weights.reduce((sum, weight, index) => sum + weight * (effects[index] ?? 0), 0) / weightTotal;
  return weights.reduce((sum, weight, index) => sum + weight * ((effects[index] ?? 0) - mean) ** 2, 0);
}
