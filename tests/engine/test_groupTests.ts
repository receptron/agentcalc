// KRUSKAL.TEST, LEVENE.TEST, BARTLETT.TEST, FISHER.TEST, TTEST.1SAMP and TUKEY.HSD, which Excel and
// Google Sheets do not have. Checked against scipy.stats and statsmodels (the fixture written by
// tests/tools/generate_group_tests_reference.py), against independent references over generated
// samples (closed-form tails, Fisher's p by enumerating every table in exact integers, and the
// engine's T.TEST where the tests coincide), and the argument rules. Generated cases print their
// seed; rerun one with GROUP_TESTS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { valuesOf } from "./formulaColumns.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { seededRandom, pick, type Random } from "./seededRandom.ts";
import type { CellValue } from "../../src/engine/types.ts";

const RELATIVE_TOLERANCE = 1e-9;
const ABSOLUTE_FLOOR = 1e-300;

const isClose = (actual: unknown, expected: number, tolerance = RELATIVE_TOLERANCE, floor = ABSOLUTE_FLOOR): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.abs(expected) + floor;

/** A fixture value: a number written in full, an error's text, or TRUE / FALSE. */
const matches = (actual: CellValue | undefined, expected: string): boolean => {
  if (expected.startsWith("#")) return actual === expected;
  if (expected === "TRUE" || expected === "FALSE") return actual === (expected === "TRUE");
  return Number.isNaN(Number(expected)) ? actual === expected : isClose(actual, Number(expected));
};

interface ReferenceCase {
  formula: string;
  columns: number[][];
  value: string;
}

interface TableCase {
  formula: string;
  columns: number[][];
  values: string[][];
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const isGrid =
  (isCell: (cell: unknown) => boolean) =>
  (value: unknown): boolean =>
    Array.isArray(value) && value.every((column) => Array.isArray(column) && column.every(isCell));
const isNumberGrid = isGrid((cell) => typeof cell === "number");
const isReferenceCase = (value: unknown): value is ReferenceCase =>
  isObject(value) &&
  typeof Reflect.get(value, "formula") === "string" &&
  typeof Reflect.get(value, "value") === "string" &&
  isNumberGrid(Reflect.get(value, "columns"));
const isTableCase = (value: unknown): value is TableCase =>
  isObject(value) &&
  typeof Reflect.get(value, "formula") === "string" &&
  isNumberGrid(Reflect.get(value, "columns")) &&
  isGrid((cell) => typeof cell === "string")(Reflect.get(value, "values"));

const FIXTURE = "group-tests-reference.json";

/** The fixture's "tables", which referenceCases (reading "cases") does not see. */
function referenceTables(): TableCase[] {
  const parsed: unknown = JSON.parse(readFileSync(new URL(`./fixtures/${FIXTURE}`, import.meta.url), "utf8"));
  const tables: unknown = isObject(parsed) ? Reflect.get(parsed, "tables") : undefined;
  assert.ok(Array.isArray(tables) && tables.length > 0 && tables.every(isTableCase));
  return tables.filter(isTableCase);
}

/** The columns as rows, a shorter column padded with blanks. */
const rowsOf = (columns: readonly (readonly (number | string)[])[]): (number | string)[][] =>
  Array.from({ length: Math.max(...columns.map((column) => column.length)) }, (_, row) => columns.map((column) => column[row] ?? ""));

describe("against scipy.stats and statsmodels", () => {
  const cases = referenceCases(FIXTURE, isReferenceCase);

  it("answers every case of the fixture within 1e-9", () => {
    cases.forEach(({ formula, columns, value }) => {
      const [answer] = valuesOf([formula], columns);
      assert.ok(matches(answer, value), `${formula} ${JSON.stringify(columns)}: ${String(answer)} vs ${value}`);
    });
  });

  it("covers each function, each centre and alternative, and the cases scipy answers NaN", () => {
    ["KRUSKAL.TEST", '"median"', '"mean"', '"trimmed"', "BARTLETT.TEST", '"two-sided"', '"less"', '"greater"', "TTEST.1SAMP"].forEach((part) =>
      assert.ok(
        cases.some(({ formula }) => formula.includes(part)),
        part,
      ),
    );
    assert.ok(cases.some(({ value }) => value === "#DIV/0!"));
    assert.ok(cases.some(({ formula, columns }) => formula.includes("trimmed") && columns.some((column) => column.length >= 20)));
  });

  it("spills statsmodels' Tukey table, with scipy's p values and intervals, for every table of the fixture", () => {
    referenceTables().forEach(({ formula, columns, values }) => {
      const answer = spilledBeside(formula, rowsOf(columns));
      values.forEach((row, r) =>
        row.forEach((value, c) => assert.ok(matches(answer[r]?.[c], value), `${formula} [${r},${c}]: ${String(answer[r]?.[c])} vs ${value}`)),
      );
    });
  });
});

const ISSUE = [
  [6, 8, 7, 9, 7.5],
  [4, 5, 3, 6, 2],
  [9, 14, 10, 12, 15],
];
const answer = (formula: string, columns: (number | string)[][] = ISSUE): CellValue | undefined => valuesOf([formula], columns)[0];
const GROUPS = "A1:A5,B1:B5,C1:C5";
const scaledIssue = (factor: number): number[][] => ISSUE.map((group) => group.map((value) => value * factor));

describe("the issue's examples", () => {
  it("answers scipy's p values", () => {
    (
      [
        [`=KRUSKAL.TEST(${GROUPS})`, 0.0024199356334442933],
        [`=LEVENE.TEST(${GROUPS})`, 0.16358820476197972],
        [`=BARTLETT.TEST(${GROUPS})`, 0.29683833256358955],
        ["=FISHER.TEST({8,2;1,5})", 0.034965034965034975],
        ["=TTEST.1SAMP({5.1,4.9,5.3,5.5,4.8},5)", 0.40178766311617997],
      ] as const
    ).forEach(([formula, expected]) => assert.ok(isClose(answer(formula), expected), formula));
  });

  it("answers scipy's Tukey p values, with statsmodels' sign and layout", () => {
    const table = spilledBeside(`=TUKEY.HSD(${GROUPS})`, rowsOf(ISSUE));
    assert.deepEqual(table[0], ["group1", "group2", "meandiff", "p-adj", "lower", "upper", "reject"]);
    assert.deepEqual(
      table.slice(1).map((row) => row.slice(0, 3)),
      [
        [1, 2, -3.5],
        [1, 3, 4.5],
        [2, 3, 8],
      ],
    );
    [0.028026291618725274, 0.006052153755805256, 4.93184006467029e-5].forEach((p, index) => assert.ok(isClose(table[index + 1]?.[3], p), String(p)));
  });

  it("answers scipy's Tukey p values and interval for three groups of three", () => {
    const groups = [
      [1, 2, 3],
      [10, 11, 12],
      [20, 21, 22],
    ];
    const table = spilledBeside("=TUKEY.HSD(A1:A3,B1:B3,C1:C3)", rowsOf(groups));
    // scipy.stats.tukey_hsd(*groups): pvalue and confidence_interval()
    [8.184390593368729e-5, 1.0258652953787362e-6, 4.460254523852569e-5].forEach((p, index) => assert.ok(isClose(table[index + 1]?.[3], p), String(p)));
    assert.ok(isClose(table[1]?.[4], 6.49476432356459) && isClose(table[1]?.[5], 11.50523567643541));
  });
});

describe("reading the ranges", () => {
  it("skips blanks and text, as ANOVA.TEST", () => {
    const gappy = [
      [6, "", 8, 7, "x", 9, 7.5],
      [4, 5, 3, 6, 2, "", ""],
      [9, 14, "n/a", 10, 12, 15, ""],
    ];
    ["KRUSKAL.TEST", "LEVENE.TEST", "BARTLETT.TEST"].forEach((name) =>
      assert.ok(isClose(answer(`=${name}(A1:A7,B1:B7,C1:C7)`, gappy), Number(answer(`=${name}(${GROUPS})`))), name),
    );
    assert.ok(isClose(answer("=TTEST.1SAMP(A1:A7,5)", gappy), Number(answer("=TTEST.1SAMP({6,8,7,9,7.5},5)"))));
  });

  it("answers the first error cell in argument order", () => {
    const withErrors = [
      [6, 8, "=NA()", 9, 7.5],
      [4, "=1/0", 3, 6, 2],
      [9, 14, 10, 12, 15],
    ];
    ["KRUSKAL.TEST", "LEVENE.TEST", "BARTLETT.TEST", "TUKEY.HSD"].forEach((name) => assert.equal(answer(`=${name}(${GROUPS})`, withErrors), "#N/A", name));
    assert.equal(answer(`=KRUSKAL.TEST(B1:B5,A1:A5)`, withErrors), "#DIV/0!");
    assert.equal(answer("=TTEST.1SAMP(A1:A5,5)", withErrors), "#N/A");
  });

  it("is 0 where scipy's statistic is infinite: no spread within some groups, a difference between them", () => {
    assert.equal(
      answer("=BARTLETT.TEST(A1:A3,B1:B3)", [
        [1, 2, 4],
        [5, 5, 5],
      ]),
      0,
    );
    assert.equal(
      answer("=LEVENE.TEST(A1:A2,B1:B2)", [
        [1, 1.1],
        [3, 5],
      ]),
      0,
    );
    assert.equal(answer('=LEVENE.TEST(A1:A2,B1:B2,"mean")', [[5], [3, 7]]), 0);
    assert.equal(
      answer("=LEVENE.TEST(A1:A2,B1:B2)", [
        [1, 2],
        [3, 4],
      ]),
      "#DIV/0!",
    );
  });

  it("is #DIV/0! where scipy has nothing to compare", () => {
    const constant = [
      [1, 1, 1],
      [1, 1, 1],
    ];
    ["KRUSKAL.TEST", "LEVENE.TEST", "BARTLETT.TEST", "TUKEY.HSD"].forEach((name) => {
      assert.equal(answer(`=${name}(A1:A3,B1:B3)`, constant), "#DIV/0!", name);
      assert.equal(answer(`=${name}(A1:A3,B1:B3)`, [[1, 2, 3], ["x"]]), "#DIV/0!", `${name} empty group`);
    });
    assert.equal(answer("=BARTLETT.TEST(A1:A3,B1:B3)", [[1, 2, 4], [5]]), "#DIV/0!");
    assert.equal(answer("=TUKEY.HSD(A1:A3,B1:B3)", [[1, 2, 4], [5]]), "#DIV/0!");
  });

  it("TUKEY.HSD takes no more groups than its pairs can be integrated in reasonable time", () => {
    const groups = Array.from({ length: 13 }, (_, index) => [index, index + 1.5]);
    const refs = groups.map((_, index) => `${String.fromCharCode(65 + index)}1:${String.fromCharCode(65 + index)}2`);
    assert.equal(answer(`=TUKEY.HSD(${refs.join(",")})`, groups), "#ERROR!");
    assert.equal(answer("=TTEST.1SAMP(A1:A3,4)", [[5, 5, 5]]), "#DIV/0!");
    assert.equal(answer("=TTEST.1SAMP(A1:A1,4)", [[5]]), "#DIV/0!");
  });

  it("TTEST.1SAMP is 0 when the mean's distance from mu passes the largest number, as scipy", () => {
    assert.equal(answer("=TTEST.1SAMP(A1:A2,1.7976931348623157E+308)", [[1, 2]]), 0);
    assert.equal(answer("=TTEST.1SAMP(A1:A2,-1.7976931348623157E+308,1)", [[1, 2]]), 0);
  });

  it("answers values near the largest and smallest numbers as their scaled copies", () => {
    [1e300, 1e-300].forEach((factor) => {
      ["LEVENE.TEST", "BARTLETT.TEST", "KRUSKAL.TEST"].forEach((name) =>
        assert.ok(isClose(answer(`=${name}(${GROUPS})`, scaledIssue(factor)), Number(answer(`=${name}(${GROUPS})`)), 1e-12), `${name} ${factor}`),
      );
      assert.ok(isClose(answer(`=TTEST.1SAMP(A1:A5,${7 * factor})`, scaledIssue(factor)), Number(answer("=TTEST.1SAMP(A1:A5,7)")), 1e-12), `t ${factor}`);
    });
  });
});

describe("LEVENE.TEST's centre", () => {
  it("is the median by default, read in any case, and left out when written empty", () => {
    const median = Number(answer(`=LEVENE.TEST(${GROUPS})`));
    assert.ok(isClose(answer(`=LEVENE.TEST(${GROUPS},"Median")`), median));
    assert.ok(isClose(answer(`=LEVENE.TEST(${GROUPS},)`), median));
    assert.ok(isClose(answer(`=LEVENE.TEST(${GROUPS},"MEAN")`), Number(answer(`=LEVENE.TEST(${GROUPS},"mean")`))));
  });

  it("is #VALUE! for another word, and an error as the centre is the answer", () => {
    assert.equal(answer(`=LEVENE.TEST(${GROUPS},"middle")`), "#VALUE!");
    assert.equal(answer(`=LEVENE.TEST(${GROUPS},IF(TRUE,"middle"))`), "#VALUE!");
    assert.equal(answer(`=LEVENE.TEST(${GROUPS},NA())`), "#N/A");
  });

  it("reads anything but text in the last place as a group, as the second place is read", () => {
    // scipy.stats.levene(*ISSUE, [2]).pvalue
    const withTwo = 0.16232675811744796;
    assert.ok(isClose(answer(`=LEVENE.TEST(${GROUPS},{2})`), withTwo));
    assert.ok(isClose(answer(`=LEVENE.TEST(${GROUPS},D1)`, [...ISSUE, [2]]), withTwo));
    // A value written in place is a group with no numbers, as ANOVA.TEST reads one.
    [`=LEVENE.TEST(${GROUPS},2)`, `=LEVENE.TEST(${GROUPS},1+1)`, `=ANOVA.TEST(${GROUPS},2)`].forEach((formula) =>
      assert.equal(answer(formula), "#DIV/0!", formula),
    );
    assert.ok(isClose(answer(`=LEVENE.TEST(${GROUPS},IF(TRUE,"MEAN"))`), Number(answer(`=LEVENE.TEST(${GROUPS},"mean")`))));
  });

  it("reads a reference or an array in the last place as a group", () => {
    assert.ok(isClose(answer("=LEVENE.TEST(A1:A5,B1:B5,{9,14,10,12,15})"), Number(answer(`=LEVENE.TEST(${GROUPS})`))));
    assert.ok(isClose(answer("=LEVENE.TEST(A1:A5,B1:B5)"), Number(answer('=LEVENE.TEST(A1:A5,B1:B5,"median")'))));
    // The second argument is always a group, read as ANOVA.TEST reads a value written in place.
    assert.equal(answer("=LEVENE.TEST(A1:A5,7)"), answer("=ANOVA.TEST(A1:A5,7)"));
  });
});

describe("FISHER.TEST's table and alternative", () => {
  it("reads a 2x2 range or array, the alternative in any case", () => {
    const table = [
      [8, 1],
      [2, 5],
    ];
    assert.ok(isClose(answer("=FISHER.TEST(A1:B2)", table), 0.034965034965034975));
    assert.ok(isClose(answer('=FISHER.TEST(A1:B2,"Greater")', table), 0.024475524475524483));
    assert.ok(isClose(answer('=FISHER.TEST({8,2;1,5},"LESS")'), 0.9991258741258742));
    assert.ok(isClose(answer("=FISHER.TEST({8,2;1,5},)"), 0.034965034965034975));
  });

  it("is #N/A for another shape, #VALUE! for a cell that is not a number, #NUM! for a count below 0 or not whole", () => {
    assert.equal(answer("=FISHER.TEST({8,2,1;1,5,2})"), "#N/A");
    assert.equal(answer("=FISHER.TEST({8,2,1,5})"), "#N/A");
    assert.equal(
      answer("=FISHER.TEST(A1:B2)", [
        [8, ""],
        [2, 5],
      ]),
      "#VALUE!",
    );
    assert.equal(
      answer("=FISHER.TEST(A1:B2)", [
        [8, "x"],
        [2, 5],
      ]),
      "#VALUE!",
    );
    assert.equal(answer("=FISHER.TEST({8,TRUE;1,5})"), "#VALUE!");
    assert.equal(answer("=FISHER.TEST({8,-2;1,5})"), "#NUM!");
    assert.equal(answer("=FISHER.TEST({8,2.5;1,5})"), "#NUM!");
    assert.equal(
      answer("=FISHER.TEST(A1:B2)", [
        [8, "=NA()"],
        [2, "=1/0"],
      ]),
      "#N/A",
    );
  });

  it("is #VALUE! for another alternative, and 1 for a row or column of zeros, as scipy", () => {
    assert.equal(answer('=FISHER.TEST({8,2;1,5},"both")'), "#VALUE!");
    assert.equal(answer("=FISHER.TEST({8,2;1,5},NA())"), "#N/A");
    assert.equal(answer("=FISHER.TEST({0,0;1,5})"), 1);
    assert.equal(answer("=FISHER.TEST({0,0;0,0})"), 1);
    assert.equal(answer('=FISHER.TEST({0,4;0,6},"greater")'), 1);
    assert.equal(answer('=FISHER.TEST({0,3;0,5},"less")'), 1);
  });

  // The hypergeometric mass of counts near 2^31 keeps about nine digits, HYPGEOM.DIST's as much as scipy's.
  const LARGE_COUNT_TOLERANCE = 1e-7;

  it("FISHER.TEST counts tables as large as HYPGEOM.DIST does, and refuses larger ones", () => {
    [
      [2147483640, 1, 1, 1],
      [1000000000, 3, 2, 5],
      [123456789, 7, 0, 5],
    ].forEach((counts) => {
      const formulas = ['"two-sided"', '"less"', '"greater"'].map(
        (alternative) => `=FISHER.TEST({${counts.join(",").replace(/,(?=[^,]*,[^,]*$)/, ";")}},${alternative})`,
      );
      enumeratedFisher(counts).forEach((expected, at) => assert.ok(isClose(answer(formulas[at] ?? ""), expected, LARGE_COUNT_TOLERANCE, 1e-300), formulas[at]));
    });
    assert.equal(answer("=FISHER.TEST({1000000000,3;2,1000000000})"), 0);
    assert.equal(answer("=FISHER.TEST({2147483640,5;1,1})"), "#NUM!");
    assert.equal(answer("=FISHER.TEST({1E+100,1;1,1})"), "#NUM!");
  });
});

describe("TTEST.1SAMP's tails", () => {
  const values = [[5.1, 4.9, 5.3, 5.5, 4.8]];
  it("is two-tailed by default, one tail half of it, a tails truncated", () => {
    const two = Number(answer("=TTEST.1SAMP(A1:A5,5)", values));
    assert.ok(isClose(answer("=TTEST.1SAMP(A1:A5,5,2)", values), two));
    assert.ok(isClose(answer("=TTEST.1SAMP(A1:A5,5,1)", values), two / 2));
    assert.ok(isClose(answer("=TTEST.1SAMP(A1:A5,5,1.9)", values), two / 2));
    assert.ok(isClose(answer("=TTEST.1SAMP(A1:A5,5,)", values), two));
  });

  it("is #NUM! for tails other than 1 or 2, and an error in mu or tails is the answer", () => {
    assert.equal(answer("=TTEST.1SAMP(A1:A5,5,3)", values), "#NUM!");
    assert.equal(answer("=TTEST.1SAMP(A1:A5,5,0)", values), "#NUM!");
    assert.equal(answer('=TTEST.1SAMP(A1:A5,"x")', values), "#VALUE!");
    assert.equal(answer("=TTEST.1SAMP(A1:A5,NA(),1)", values), "#N/A");
  });
});

// ---------------------------------------------------------------- generated samples

const baseSeed = Number(process.env.GROUP_TESTS_SEED ?? Date.now() % 1_000_000);
const CASES = 60;
const TUKEY_CASES = 8;
const FISHER_CASES = 80;

const sample = (random: Random, size: number): number[] =>
  Array.from({ length: size }, () => Math.round((random() * 20 - 5) * 10 ** pick(random, [0, 1])) / 10 ** pick(random, [0, 1]));

const groupsOf = (random: Random, count: number, smallest: number): number[][] =>
  Array.from({ length: count }, () => sample(random, smallest + Math.floor(random() * 12)));

const rangesOf = (groups: readonly unknown[][]): string => groups.map((group, index) => `${"ABCDEF"[index]}1:${"ABCDEF"[index]}${group.length}`).join(",");

const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
const squares = (values: readonly number[], centre: number): number => values.reduce((sum, value) => sum + (value - centre) ** 2, 0);

/** The one-way F of groups, from its textbook sums of squares. */
function fStatistic(groups: readonly number[][]): number {
  const all = groups.flat();
  const between = groups.reduce((sum, group) => sum + group.length * (mean(group) - mean(all)) ** 2, 0);
  const within = groups.reduce((sum, group) => sum + squares(group, mean(group)), 0);
  return between / (groups.length - 1) / (within / (all.length - groups.length));
}

/** P(F > f) with 2 and d2 degrees of freedom, in closed form. */
const fTwoUpper = (f: number, d2: number): number => (1 + (2 * f) / d2) ** (-d2 / 2);

/** Kruskal-Wallis' H as the between-group share of the variance of the mid-ranks, which carries
 *  the tie correction in it. */
function kruskalH(groups: readonly number[][]): number {
  const all = groups.flat();
  const rank = (value: number): number => all.filter((other) => other < value).length + (all.filter((other) => other === value).length + 1) / 2;
  const ranked = groups.map((group) => group.map(rank));
  const middle = (all.length + 1) / 2;
  return ((all.length - 1) * ranked.reduce((sum, group) => sum + group.length * (mean(group) - middle) ** 2, 0)) / squares(ranked.flat(), middle);
}

const median = (values: readonly number[]): number => {
  const sorted = values.toSorted((left, right) => left - right);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[half] ?? 0) : ((sorted[half - 1] ?? 0) + (sorted[half] ?? 0)) / 2;
};

describe(`generated samples (seed ${baseSeed}; rerun with GROUP_TESTS_SEED=${baseSeed})`, () => {
  it("three groups: KRUSKAL.TEST, LEVENE.TEST and BARTLETT.TEST equal the closed-form tails of their textbook statistics", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach((_, index) => {
      const groups = groupsOf(random, 3, 2);
      const ranges = rangesOf(groups);
      const [kruskal, levene, bartlett] = valuesOf([`=KRUSKAL.TEST(${ranges})`, `=LEVENE.TEST(${ranges})`, `=BARTLETT.TEST(${ranges})`], groups);
      const label = `case ${index} ${JSON.stringify(groups)}`;
      const h = kruskalH(groups);
      assert.ok(Number.isFinite(h) ? isClose(kruskal, Math.exp(-h / 2), 1e-8, 1e-15) : kruskal === "#DIV/0!", `${label} kruskal ${String(kruskal)}`);
      const distances = groups.map((group) => group.map((value) => Math.abs(value - median(group))));
      const f = fStatistic(distances);
      assert.ok(
        Number.isNaN(f) ? levene === "#DIV/0!" : isClose(levene, fTwoUpper(f, groups.flat().length - 3), 1e-8, 1e-15),
        `${label} levene ${String(levene)}`,
      );
      const variances = groups.map((group) => squares(group, mean(group)) / (group.length - 1));
      // A group that never varies beside one that does makes the statistic infinite, and the tail 0.
      if (variances.every((variance) => !(variance > 0))) return assert.equal(bartlett, "#DIV/0!", label);
      const within = groups.flat().length - 3;
      const pooled = groups.reduce((sum, group, at) => sum + (group.length - 1) * (variances[at] ?? 0), 0) / within;
      const t =
        (within * Math.log(pooled) - groups.reduce((sum, group, at) => sum + (group.length - 1) * Math.log(variances[at] ?? 1), 0)) /
        (1 + (groups.reduce((sum, group) => sum + 1 / (group.length - 1), 0) - 1 / within) / 6);
      assert.ok(isClose(bartlett, Math.exp(-t / 2), 1e-8, 1e-15), `${label} bartlett ${String(bartlett)}`);
    });
  });

  it("TTEST.1SAMP equals T.TEST's paired test against a column of mu, and each p lies in [0, 1]", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach((_, index) => {
      const values = sample(random, 2 + Math.floor(random() * 30));
      const mu = pick(random, [0, 1, 2.5, -3]);
      const tails = pick(random, [1, 2]);
      const size = values.length;
      const [own, paired] = valuesOf(
        [`=TTEST.1SAMP(A1:A${size},${mu},${tails})`, `=T.TEST(A1:A${size},B1:B${size},${tails},1)`],
        [values, values.map(() => mu)],
      );
      assert.ok(
        typeof own === "string" ? own === paired : isClose(own, Number(paired), 1e-12, 1e-300) && own >= 0 && own <= 1,
        `case ${index} ${JSON.stringify(values)}: ${String(own)} vs ${String(paired)}`,
      );
    });
  });

  it("two groups: TUKEY.HSD's p is the pooled T.TEST's, and its interval is the t interval of the difference", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: TUKEY_CASES }).forEach((_, index) => {
      const groups = groupsOf(random, 2, 2);
      const [a = [], b = []] = groups;
      const table = spilledBeside(`=TUKEY.HSD(${rangesOf(groups)})`, rowsOf(groups));
      const [tTest] = valuesOf([`=T.TEST(${rangesOf(groups)},2,2)`], groups);
      const label = `case ${index} ${JSON.stringify(groups)}`;
      if (typeof tTest !== "number") return assert.equal(table[0]?.[0], tTest, label);
      const row = table[1] ?? [];
      const difference = mean(b) - mean(a);
      const df = a.length + b.length - 2;
      const error = Math.sqrt(((squares(a, mean(a)) + squares(b, mean(b))) / df) * (1 / a.length + 1 / b.length));
      const [critical] = valuesOf([`=T.INV.2T(0.05,${df})`]);
      assert.ok(isClose(row[3], tTest, 1e-8, 1e-14), `${label} p ${String(row[3])} vs ${tTest}`);
      assert.ok(isClose(row[4], difference - Number(critical) * error, 1e-9, 1e-12), `${label} lower ${String(row[4])}`);
      assert.ok(isClose(row[5], difference + Number(critical) * error, 1e-9, 1e-12), `${label} upper ${String(row[5])}`);
    });
  });

  it("FISHER.TEST equals the probabilities of every table with the same margins, summed in exact integers", () => {
    const random = seededRandom(baseSeed + 3);
    Array.from({ length: FISHER_CASES }).forEach((_, index) => {
      const top = pick(random, [3, 8, 25, 70]);
      const counts = Array.from({ length: 4 }, () => Math.floor(random() * (top + 1)));
      const [a = 0, b = 0, c = 0, d = 0] = counts;
      const formulas = ['"two-sided"', '"less"', '"greater"'].map((alternative) => `=FISHER.TEST({${a},${b};${c},${d}},${alternative})`);
      const answers = valuesOf(formulas);
      enumeratedFisher(counts).forEach((expected, at) =>
        assert.ok(isClose(answers[at], expected, 1e-12, 1e-300), `case ${index} ${formulas[at]}: ${String(answers[at])} vs ${expected}`),
      );
    });
  });
});

const binomial = (n: number, k: number): bigint =>
  Array.from({ length: Math.min(k, n - k) }, (_, i) => i).reduce((product, i) => (product * BigInt(n - i)) / BigInt(i + 1), 1n);

// Digits kept past the leading one when a ratio of two integers is turned into a double.
const RATIO_DIGITS = 25;

/** numerator / denominator to a double's precision, however small. */
function ratio(numerator: bigint, denominator: bigint): number {
  if (numerator === 0n) return 0;
  const shift = Math.max(0, denominator.toString().length - numerator.toString().length + RATIO_DIGITS);
  return Number((numerator * 10n ** BigInt(shift)) / denominator) / 10 ** shift;
}

/** Fisher's two-sided, lower and upper p for [[a, b], [c, d]], each table weighted C(n1, x)·C(n2, n − x). */
function enumeratedFisher([a = 0, b = 0, c = 0, d = 0]: readonly number[]): number[] {
  const [n1, n2, n] = [a + b, c + d, a + c];
  if (n1 === 0 || n2 === 0 || n === 0 || b + d === 0) return [1, 1, 1];
  const lowest = Math.max(0, n - n2);
  const support = Array.from({ length: Math.min(n, n1) - lowest + 1 }, (_, offset) => lowest + offset);
  const weight = (x: number): bigint => binomial(n1, x) * binomial(n2, n - x);
  const total = support.reduce((sum, x) => sum + weight(x), 0n);
  const share = (xs: number[]): number =>
    ratio(
      xs.reduce((sum, x) => sum + weight(x), 0n),
      total,
    );
  return [share(support.filter((x) => weight(x) <= weight(a))), share(support.filter((x) => x <= a)), share(support.filter((x) => x >= a))];
}
