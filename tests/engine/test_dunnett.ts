// DUNNETT.TEST, which Excel and Google Sheets do not have. Checked against scipy's dunnett (the fixture
// written by tests/tools/generate_dunnett_reference.py, whose p values and intervals are a deterministic
// integral checked there against scipy's randomised ones), against the argument and error rules, against
// Student's t for one treatment, and over generated samples for what must hold: a change of scale moves
// diff and the interval with it and leaves t and p alone, p lies between one comparison's Student p and
// Bonferroni's, the interval holds diff, and a two-sided p is at least the one-sided p on the side t
// falls. Generated cases print their seed; rerun one with DUNNETT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { isClose, rowsOf } from "./scipyReference.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { dunnett, type DunnettAlternative } from "../../src/engine/functions/dunnett-math.ts";
import { DIV_ZERO_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { functionRegistry, type FunctionContext } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";

interface DunnettCase {
  groups: number[][];
  alternative: DunnettAlternative;
  rows: (number | null)[][];
}

const isNumberList = (value: unknown): value is number[] => Array.isArray(value) && value.every((item) => typeof item === "number");
const isRow = (value: unknown): value is (number | null)[] => Array.isArray(value) && value.every((item) => item === null || typeof item === "number");
const isAlternative = (value: unknown): value is DunnettAlternative => value === "two-sided" || value === "less" || value === "greater";
const isCase = (value: unknown): value is DunnettCase =>
  typeof value === "object" &&
  value !== null &&
  "groups" in value &&
  "alternative" in value &&
  "rows" in value &&
  Array.isArray(value.groups) &&
  value.groups.every(isNumberList) &&
  isAlternative(value.alternative) &&
  Array.isArray(value.rows) &&
  value.rows.every(isRow);

function fixtureCases(): DunnettCase[] {
  const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/dunnett-reference.json", import.meta.url), "utf8"));
  const cases: unknown = typeof parsed === "object" && parsed !== null && "cases" in parsed ? parsed.cases : null;
  assert.ok(Array.isArray(cases) && cases.length > 0 && cases.every(isCase), "dunnett-reference.json holds cases");
  return cases.filter(isCase);
}

const LETTERS = "ABCDEFGHIJKLMN";
const FIXTURE_TOLERANCE = 1e-9;
const ABSOLUTE_FLOOR = 1e-15;
const HEADER = ["group", "diff", "statistic", "pval", "lower", "upper"];

const rangesOf = (groups: readonly unknown[][]): string => groups.map((group, index) => `${LETTERS[index]}1:${LETTERS[index]}${group.length}`).join(",");
const formulaOf = (groups: readonly unknown[][], alternative: string): string => `=DUNNETT.TEST(${rangesOf(groups)},"${alternative}")`;
/** p is compared relatively however small, so a far-out tail must keep its size; the other columns may
 *  cancel to near 0, so they have an absolute floor. */
const P_COLUMN = 3;
const cellMatches = (actual: CellValue | undefined, expected: number | null, column: number): boolean =>
  expected === null ? actual === "" : isClose(actual, expected, FIXTURE_TOLERANCE, column === P_COLUMN ? 0 : ABSOLUTE_FLOOR);

/** The table DUNNETT's rule answers, failing the test where it answers an error. */
function tableOf(groups: readonly number[][], alternative: DunnettAlternative): CellValue[][] {
  const table = dunnett(groups, alternative);
  assert.ok(Array.isArray(table), `${alternative} ${JSON.stringify(groups)}: ${String(table)}`);
  return table;
}

function assertMatchesCase(table: CellValue[][], { groups, alternative, rows }: DunnettCase): void {
  const label = `${alternative} ${JSON.stringify(groups)}`;
  assert.deepEqual(table[0], HEADER, label);
  assert.equal(table.length, rows.length + 1, label);
  rows.forEach((row, r) =>
    row.forEach((value, c) =>
      assert.ok(cellMatches(table[r + 1]?.[c], value, c), `${label} [${r + 1},${c}]: ${String(table[r + 1]?.[c])} vs ${String(value)}`),
    ),
  );
}

describe("against scipy's dunnett", () => {
  const cases = fixtureCases();

  it("answers every case of the fixture within 1e-9", () => {
    cases.forEach((reference) => assertMatchesCase(tableOf(reference.groups, reference.alternative), reference));
  });

  it("spills the same table from the sheet, for each alternative", () => {
    cases
      .slice(0, 3)
      .forEach((reference) => assertMatchesCase(spilledBeside(formulaOf(reference.groups, reference.alternative), rowsOf(reference.groups)), reference));
  });
});

const groups = [
  [1, 2, 3],
  [2, 4, 5],
];
const spill = (formula: string, columns: readonly (readonly (number | string)[])[] = groups): CellValue[][] => spilledBeside(formula, rowsOf(columns));

describe("arguments", () => {
  it("takes two-sided by default and reads the alternative in any case", () => {
    assert.deepEqual(spill("=DUNNETT.TEST(A1:A3,B1:B3)"), spill('=DUNNETT.TEST(A1:A3,B1:B3,"two-sided")'));
    assert.deepEqual(spill('=DUNNETT.TEST(A1:A3,B1:B3,"GREATER")'), spill('=DUNNETT.TEST(A1:A3,B1:B3,"greater")'));
  });

  it("answers #VALUE! for an unknown alternative", () => {
    assert.equal(spill('=DUNNETT.TEST(A1:A3,B1:B3,"bigger")')[0]?.[0], "#VALUE!");
  });

  it("refuses a lone range, and answers #DIV/0! with no treatment, an empty group, or no degrees of freedom", () => {
    assert.equal(spill("=DUNNETT.TEST(A1:A3)")[0]?.[0], "#ERROR!");
    assert.equal(dunnett([[1, 2, 3]], "two-sided"), DIV_ZERO_ERROR);
    assert.equal(dunnett([[1, 2], []], "two-sided"), DIV_ZERO_ERROR);
    assert.equal(dunnett([[1], [2]], "two-sided"), DIV_ZERO_ERROR);
  });
});

describe("errors and edges of the table", () => {
  it("answers the first error among the values", () => {
    assert.equal(
      spill("=DUNNETT.TEST(A1:A3,B1:B3)", [
        [1, "=NA()", 3],
        [2, 4, 5],
      ])[0]?.[0],
      "#N/A",
    );
  });

  it("answers #VALUE! past twelve groups, before any integral, with or without an alternative", () => {
    const groupsOfCount = (count: number): number[][] => Array.from({ length: count }, (_, index) => [index, index + 1, index + 3]);
    const lone = [[1, 2, 3]];
    [257, 300].forEach((count) => {
      const ranges = Array.from({ length: count }, () => "A1:A3").join(",");
      assert.equal(spill(`=DUNNETT.TEST(${ranges})`, lone)[0]?.[0], "#VALUE!", `${count} ranges`);
      assert.equal(spill(`=DUNNETT.TEST(${ranges},"greater")`, lone)[0]?.[0], "#VALUE!", `${count} ranges, greater`);
    });
    const withError = [[1, "=NA()", 3]];
    [13, 257].forEach((count) => {
      const ranges = Array.from({ length: count }, () => "A1:A3").join(",");
      assert.equal(spill(`=DUNNETT.TEST(${ranges})`, withError)[0]?.[0], "#VALUE!", `${count} ranges holding #N/A`);
    });
    [13, 14].forEach((count) => {
      const many = groupsOfCount(count);
      assert.equal(spill(`=DUNNETT.TEST(${rangesOf(many)})`, many)[0]?.[0], "#VALUE!", `${count} groups`);
      assert.equal(spill(`=DUNNETT.TEST(${rangesOf(many)},"greater")`, many)[0]?.[0], "#VALUE!", `${count} groups, greater`);
    });
  });

  it("reads nothing, not even the last argument, when every argument but it is already too many groups", () => {
    const read: string[] = [];
    const context: FunctionContext = {
      functionName: "DUNNETT.TEST",
      getCellValue: () => 0,
      getRangeValues: (range) => {
        read.push(range);
        return [];
      },
      evaluateFormula: (formula) => {
        read.push(formula);
        return 0;
      },
    };
    const args = [...Array.from({ length: 13 }, () => "A1:A3"), "SUM(Z1:Z1000000)"];
    assert.equal(functionRegistry.get("DUNNETT.TEST")?.handler(args, context), VALUE_ERROR);
    assert.deepEqual(read, []);
  });

  it("takes a one-value group as scipy does, its spread zero within the pooled variance", () => {
    const table = tableOf([[1, 2, 3], [5], [2, 4]], "two-sided");
    assert.equal(table.length, 3);
    assert.equal(table[1]?.[1], 3);
  });
});

describe("groups that do not vary, and one-sided intervals", () => {
  it("answers t #NUM! and p 0 or 1 where no group varies and the means differ, #DIV/0! where one equals the control's", () => {
    assert.deepEqual(
      tableOf(
        [
          [2, 2],
          [3, 3],
        ],
        "greater",
      )[1]?.slice(0, 4),
      [2, 1, NUM_ERROR, 0],
    );
    assert.equal(
      tableOf(
        [
          [2, 2],
          [3, 3],
        ],
        "less",
      )[1]?.[3],
      1,
    );
    assert.equal(
      dunnett(
        [
          [2, 2],
          [3, 3],
          [2, 2],
        ],
        "two-sided",
      ),
      DIV_ZERO_ERROR,
    );
  });

  it("leaves blank the side of the interval a one-sided test leaves open", () => {
    assert.equal(tableOf(groups, "greater")[1]?.[5], "");
    assert.equal(tableOf(groups, "less")[1]?.[4], "");
  });
});

describe("numerical edges", () => {
  it("keeps a small p where unequal groups put the tail far out in the shared normal", () => {
    const groups = [[0, 0.5], Array.from({ length: 1000 }, () => [14, 16]).flat(), [0.2, 0.4, 0.3]];
    const table = tableOf(groups, "two-sided");
    const statistic = numberAt(table, 1, STATISTIC);
    const df = groups.flat().length - groups.length;
    const single = 2 * Number(formulaValue(`=T.DIST.RT(${Math.abs(statistic)},${df})`));
    const p = numberAt(table, 1, PVAL);
    assert.ok(single > 0 && p >= single * (1 - 1e-12) && p <= 2 * single * (1 + 1e-12), `${p} vs ${single}`);
  });

  it("answers interval ends that are doubles though their parts overflow, and #NUM! for those that are not", () => {
    // One degree of freedom: s² = 2·(1e307)², se = s·√(1/2 + 1) = √3·1e307, and c·se passes the largest number.
    const [, diff, , , lower, upper] = tableOf([[0], [9e307, 1.1e308]], "two-sided")[1] ?? [];
    const critical = Number(formulaValue("=T.INV.2T(0.05,1)"));
    assert.ok(isClose(diff, 1e308, 1e-15));
    assert.ok(isClose(lower, 1e307 * (10 - critical * Math.sqrt(3)), 1e-9), String(lower));
    assert.equal(upper, NUM_ERROR);
  });
});

describe("numerical edges, narrow and extreme", () => {
  it("resolves a step in W far narrower than W's bulk: the orthant probability for statistics of 0", () => {
    const half = Array.from({ length: 100000 }, () => [-1, 1]).flat();
    // Two comparisons with correlation ρ = n/(n + n₀) past 0: 1/4 + asin(ρ)/(2π).
    const exact = 0.75 - Math.asin(200000 / 200001) / (2 * Math.PI);
    assert.ok(isClose(numberAt(tableOf([[0], half, half], "greater"), 1, PVAL), exact, 1e-9));
  });

  it("keeps the normal mass of a large negative one-sided bound: mpmath's bivariate Cauchy probability", () => {
    // mpmath at 30 digits: 1 − P(T₁ ≤ t, T₂ ≤ t) on one degree of freedom, t ≈ −1e6.
    const table = tableOf([[-1, 1], [-1732050.8075688772], [0]], "greater");
    assert.ok(isClose(numberAt(table, 1, PVAL), 0.9999998654664123, 1e-12));
  });

  it("answers a finite p where c·s passes the largest number: mpmath's √(2/π)·E[max(X₁, X₂)⁺]/t on one degree of freedom", () => {
    // S = |Z| on one degree of freedom, flat where s ≈ u/t; mpmath at 30 digits gives 4.348193908027913666e-308.
    const p = numberAt(tableOf([[-1, 1], [2e307], [0]], "greater"), 1, PVAL);
    assert.ok(isClose(p, 4.348193908027914e-308, 1e-9, 0), String(p));
  });

  it("answers p 1, not NaN, where c·s passes the most negative number", () => {
    const table = tableOf([[-1, 1], [-1e308], [0]], "greater");
    assert.equal(numberAt(table, 1, PVAL), 1);
    assert.ok(Number.isFinite(numberAt(table, 2, PVAL)));
  });

  it("keeps a subnormal se beside a normal diff", () => {
    // diff = x + m/2 and se = m/2 exactly; the ends round once, to x − 2m and x + 3m.
    const [x, m] = [2 ** -1022, Number.MIN_VALUE];
    const row =
      tableOf(
        [
          [0, 0],
          [x, x + m],
        ],
        "two-sided",
      )[1] ?? [];
    assert.deepEqual(row.slice(LOWER), [x - 2 * m, x + 3 * m]);
  });

  it("keeps a subnormal interval's digits", () => {
    // diff and se are both MIN_VALUE/2; on two degrees of freedom c·se rounds the ends to -2m and 3m.
    const row =
      tableOf(
        [
          [0, 0],
          [0, Number.MIN_VALUE],
        ],
        "two-sided",
      )[1] ?? [];
    assert.deepEqual(row.slice(LOWER), [-2 * Number.MIN_VALUE, 3 * Number.MIN_VALUE]);
  });
});

describe("one treatment is Student's t", () => {
  it("has Student's two-sided p and critical value, as scipy's t.sf and t.ppf give them", () => {
    // scipy 1.18.1 on 7 degrees of freedom: 2·t.sf(3.091619818204138, 7) and t.ppf(0.975, 7).
    const [, diff = 0, statistic = 0, pval, lower = 0] =
      tableOf(
        [
          [4.1, 5.3, 6.2, 5.0, 4.4],
          [6.3, 5.9, 7.4, 6.6],
        ],
        "two-sided",
      )[1] ?? [];
    assert.ok(isClose(statistic, 3.091619818204138, 1e-12));
    assert.ok(isClose(pval, 0.017527107543033247, 1e-9));
    assert.ok(isClose((Number(diff) - Number(lower)) / (Number(diff) / Number(statistic)), 2.364624251592784, 1e-9));
  });
});

// ---------------------------------------------------------------- generated samples

const baseSeed = Number(process.env["DUNNETT_SEED"] ?? Date.now() % 1_000_000);
/** Each table costs a root of the multivariate t tail, a double integral at each step, so trials are few. */
const TRIALS = 3;
const SCALE = 4;
const ALTERNATIVES: DunnettAlternative[] = ["two-sided", "less", "greater"];
const [DIFF, STATISTIC, PVAL, LOWER, UPPER] = [1, 2, 3, 4, 5];

const sample = (random: Random, size: number, centre: number): number[] => Array.from({ length: size }, () => Math.round((centre + random() * 6) * 100) / 100);
const groupsOf = (random: Random): number[][] =>
  Array.from({ length: 2 + Math.floor(random() * 3) }, () => sample(random, 2 + Math.floor(random() * 6), Math.floor(random() * 3)));
const numberAt = (table: CellValue[][], row: number, column: number): number => {
  const value = table[row]?.[column];
  return typeof value === "number" ? value : Number.NaN;
};

describe(`generated samples (seed ${baseSeed}; rerun with DUNNETT_SEED=${baseSeed})`, () => {
  it("a change of scale moves diff and the interval with it and leaves t and p alone", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const groups = groupsOf(random);
      const [plain, scaled] = [
        tableOf(groups, "two-sided"),
        tableOf(
          groups.map((group) => group.map((value) => value * SCALE)),
          "two-sided",
        ),
      ];
      plain.slice(1).forEach((_, index) => {
        const row = index + 1;
        [DIFF, LOWER, UPPER].forEach((column) =>
          assert.ok(isClose(numberAt(scaled, row, column), SCALE * numberAt(plain, row, column), 1e-9, 1e-12), JSON.stringify(groups)),
        );
        [STATISTIC, PVAL].forEach((column) =>
          assert.ok(isClose(numberAt(scaled, row, column), numberAt(plain, row, column), 1e-9, 1e-15), JSON.stringify(groups)),
        );
      });
    });
  });

  it("p lies between one comparison's and Bonferroni's, the interval holds diff, and two-sided p is at least the one-sided p on t's side", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const groups = groupsOf(random);
      const [twoSided, less, greater] = ALTERNATIVES.map((alternative) => tableOf(groups, alternative));
      twoSided.slice(1).forEach((_, index) => {
        const row = index + 1;
        const p = numberAt(twoSided, row, PVAL);
        assert.ok(p >= 0 && p <= 1, JSON.stringify(groups));
        assert.ok(
          numberAt(twoSided, row, LOWER) <= numberAt(twoSided, row, DIFF) && numberAt(twoSided, row, DIFF) <= numberAt(twoSided, row, UPPER),
          JSON.stringify(groups),
        );
        const oneSided = numberAt(twoSided, row, STATISTIC) >= 0 ? greater : less;
        assert.ok(p >= numberAt(oneSided, row, PVAL) * (1 - 1e-12), JSON.stringify(groups));
        const df = groups.flat().length - groups.length;
        const single = Number(formulaValue(`=T.DIST.2T(${Math.abs(numberAt(twoSided, row, STATISTIC))},${df})`));
        assert.ok(p >= single * (1 - 1e-9) && p <= Math.min(1, (groups.length - 1) * single) * (1 + 1e-9), `${JSON.stringify(groups)}: ${p} vs ${single}`);
      });
    });
  });
});
