// CHISQ.CONTINGENCY, CRAMERS.V, PROPORTIONS.ZTEST and MCNEMAR.TEST, which Excel and Google Sheets do
// not have. Checked against scipy.stats and statsmodels (the fixture written by
// tests/tools/generate_count_tests_reference.py), against independent references over generated
// tables (Pearson's statistic from its definition, the engine's CHISQ.DIST.RT, BINOM.DIST and
// NORM.S.DIST over statistics computed here), and the argument rules. Generated cases print their
// seed; rerun one with COUNT_TESTS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valuesOf } from "./formulaColumns.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { expectReferenceCases, expectReferenceTables, isClose, referenceTables } from "./scipyReference.ts";
import { seededRandom, pick, type Random } from "./seededRandom.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { cramersV, isPerfectAssociation } from "../../src/engine/functions/contingency-math.ts";
import { DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";

const FIXTURE = "count-tests-reference.json";

const answer = (formula: string, columns: (number | string)[][] = []): CellValue | undefined => valuesOf([formula], columns)[0];
const spilled = (formula: string): CellValue[][] => spilledBeside(formula, [[""]]);

describe("against scipy.stats and statsmodels", () => {
  it("answers every case of the fixture within 1e-9", () => {
    const cases = expectReferenceCases(FIXTURE);
    ["CRAMERS.V", "PROPORTIONS.ZTEST", '"smaller"', '"larger"', "MCNEMAR.TEST(A1:B2)", "FALSE,TRUE", "FALSE,FALSE"].forEach((part) =>
      assert.ok(
        cases.some(({ formula }) => formula.includes(part)),
        part,
      ),
    );
    ["#DIV/0!", "#NUM!"].forEach((error) => assert.ok(cases.some(({ value }) => value === error)));
  });

  it("spills scipy's chi2_contingency for every table of the fixture, Yates' correction by default", () => {
    expectReferenceTables(FIXTURE);
    const formulas = referenceTables(FIXTURE).map(({ formula }) => formula);
    [",FALSE)", ",TRUE)", "A1:C2)", "A1:A3)", "A1:C3)"].forEach((part) =>
      assert.ok(
        formulas.some((formula) => formula.includes(part)),
        part,
      ),
    );
  });
});

describe("the issue's examples", () => {
  it("CHISQ.CONTINGENCY spills statistic, pvalue, dof and the expected counts", () => {
    // scipy.stats.chi2_contingency([[10, 20], [30, 40]])
    const table = spilled("=CHISQ.CONTINGENCY({10,20;30,40})");
    assert.deepEqual(
      table.map((row) => row[0]),
      ["statistic", "pvalue", "dof", "expected_freq", 12, 28],
    );
    assert.ok(isClose(table[0]?.[1], 0.4464285714285714) && isClose(table[1]?.[1], 0.5040358664525046));
    assert.deepEqual(table.slice(2), [
      ["dof", 1],
      ["expected_freq", ""],
      [12, 18],
      [28, 42],
    ]);
  });

  it("pads the label rows to a wider table, and a single row has no degrees of freedom", () => {
    assert.deepEqual(spilled("=CHISQ.CONTINGENCY({10,20,5;30,40,9})")[2], ["dof", 2, ""]);
    assert.deepEqual(spilled("=CHISQ.CONTINGENCY({1,2,3})"), [
      ["statistic", 0, ""],
      ["pvalue", 1, ""],
      ["dof", 0, ""],
      ["expected_freq", "", ""],
      [1, 2, 3],
    ]);
  });

  it("answers scipy's and statsmodels' values", () => {
    const expectations: [string, number][] = [
      ["=CRAMERS.V({10,20;30,40})", 0.0890870806374748],
      ["=PROPORTIONS.ZTEST({15,25},{100,110})", 0.1543821385123805],
      ['=PROPORTIONS.ZTEST({15,25},{100,110},"larger")', 0.9228089307438098],
      ["=MCNEMAR.TEST({10,5;3,12})", 0.7265625],
      ["=MCNEMAR.TEST({10,5;3,12},FALSE)", 0.7236736098317629],
      ["=MCNEMAR.TEST({10,5;3,12},FALSE,FALSE)", 0.47950012218695337],
    ];
    expectations.forEach(([formula, expected]) => assert.ok(isClose(answer(formula), expected), `${formula}: ${String(answer(formula))}`));
  });
});

const table = [
  [10, 20],
  [30, 40],
];

describe("reading the table", () => {
  it("reads a range as its array", () => {
    assert.deepEqual(spilledBeside("=CHISQ.CONTINGENCY(A1:B2)", table), spilled("=CHISQ.CONTINGENCY({10,20;30,40})"));
    ["CRAMERS.V", "MCNEMAR.TEST"].forEach((name) =>
      assert.equal(
        answer(`=${name}(A1:B2)`, [
          [10, 30],
          [20, 40],
        ]),
        answer(`=${name}({10,20;30,40})`),
        name,
      ),
    );
  });

  it("answers the first error cell, #VALUE! for a cell that is not a number, #NUM! for a count below 0", () => {
    ["CHISQ.CONTINGENCY", "CRAMERS.V", "MCNEMAR.TEST"].forEach((name) => {
      assert.equal(
        answer(`=${name}(A1:B2)`, [
          ["=NA()", 30],
          ["=1/0", 40],
        ]),
        "#N/A",
        name,
      );
      assert.equal(
        answer(`=${name}(A1:B2)`, [
          [10, 30],
          ["", 40],
        ]),
        "#VALUE!",
        `${name} blank`,
      );
      assert.equal(answer(`=${name}({10,"x";30,40})`), "#VALUE!", `${name} text`);
      assert.equal(answer(`=${name}({10,TRUE;30,40})`), "#VALUE!", `${name} TRUE`);
      assert.equal(answer(`=${name}({10,-1;30,40})`), "#NUM!", `${name} negative`);
    });
  });

  it("takes counts that are not whole only in CHISQ.CONTINGENCY, as scipy", () => {
    assert.equal(spilled("=CHISQ.CONTINGENCY({10.5,20;30,40.25})")[2]?.[1], 1);
    assert.equal(answer("=CRAMERS.V({10.5,20;30,40})"), "#NUM!");
    assert.equal(answer("=MCNEMAR.TEST({10,2.5;3,12})"), "#NUM!");
  });
});

describe("reading the table", () => {
  it("is #DIV/0! for a row or column of zeros, where scipy raises", () => {
    ["{0,0;3,4}", "{3,0;4,0}", "{0,0;0,0}", "{0}"].forEach((array) => {
      assert.equal(answer(`=CHISQ.CONTINGENCY(${array})`), "#DIV/0!", array);
      assert.equal(answer(`=CRAMERS.V(${array})`), "#DIV/0!", array);
    });
    assert.ok(
      isClose(
        answer("=CRAMERS.V({0,5;3,4})"),
        Number(
          answer("=CRAMERS.V(A1:B2)", [
            [0, 3],
            [5, 4],
          ]),
        ),
      ),
    );
  });

  it("CRAMERS.V is #DIV/0! for a single row or column, and lies in [0, 1]", () => {
    assert.equal(answer("=CRAMERS.V({1,2,3})"), "#DIV/0!");
    assert.equal(answer("=CRAMERS.V({4;7;9})"), "#DIV/0!");
    assert.equal(answer("=CRAMERS.V({5,0;0,7})"), 1);
    assert.equal(answer("=CRAMERS.V({5,5;5,5})"), 0);
  });

  it("CRAMERS.V of a perfect association is exactly 1, uncorrected; Yates' correction lowers it", () => {
    ["{1,0,0,0;0,3,8,8}", "{1,0;0,3;0,8;0,8}", "{0,2,2;1,0,0}", "{4,0,0;0,0,9;0,6,0}"].forEach((array) => {
      assert.equal(answer(`=CRAMERS.V(${array})`), 1, array);
      assert.equal(answer(`=CRAMERS.V(${array},TRUE)`), 1, `${array} corrected, more than one degree of freedom`);
    });
    assert.ok(Number(answer("=CRAMERS.V({5,0;0,7},TRUE)")) < 1);
  });

  it("is #NUM! for counts whose total passes the largest number", () => {
    assert.equal(answer("=CHISQ.CONTINGENCY({1E+308,1E+308;1,1})"), "#NUM!");
    assert.equal(answer("=PROPORTIONS.ZTEST({1E+308,1},{1E+308,1E+308})"), "#NUM!");
    ["", ",FALSE", ",FALSE,FALSE"].forEach((flags) => assert.equal(answer(`=MCNEMAR.TEST({1,1E+308;1E+308,1}${flags})`), "#NUM!", flags));
  });

  it("MCNEMAR.TEST takes a 2x2 table only, and reads its flags as FISHER.TEST's caller would", () => {
    ["{1,2,3;4,5,6}", "{1,2,3,4}", "{1;2;3;4}"].forEach((array) => assert.equal(answer(`=MCNEMAR.TEST(${array})`), "#N/A", array));
    assert.equal(answer("=MCNEMAR.TEST({10,5;3,12},TRUE,FALSE)"), answer("=MCNEMAR.TEST({10,5;3,12})"));
    assert.equal(answer("=MCNEMAR.TEST({10,5;3,12},0)"), answer("=MCNEMAR.TEST({10,5;3,12},FALSE)"));
    assert.equal(answer("=MCNEMAR.TEST({10,5;3,12},)"), answer("=MCNEMAR.TEST({10,5;3,12})"));
    assert.equal(answer("=MCNEMAR.TEST({10,5;3,12},NA())"), "#N/A");
    assert.equal(answer('=MCNEMAR.TEST({10,5;3,12},"x")'), "#VALUE!");
  });
});

describe("reading the table", () => {
  it("MCNEMAR.TEST without discordant pairs: 1 exact, #DIV/0! otherwise", () => {
    assert.equal(answer("=MCNEMAR.TEST({10,0;0,12})"), 1);
    assert.equal(answer("=MCNEMAR.TEST({10,0;0,12},FALSE)"), "#DIV/0!");
    assert.equal(answer("=MCNEMAR.TEST({10,0;0,12},FALSE,FALSE)"), "#DIV/0!");
  });

  it("CHISQ.CONTINGENCY's and CRAMERS.V's correction flag: an error is the answer, text #VALUE!", () => {
    assert.equal(answer("=CHISQ.CONTINGENCY({10,20;30,40},NA())"), "#N/A");
    assert.equal(answer('=CRAMERS.V({10,20;30,40},"x")'), "#VALUE!");
    assert.deepEqual(spilled("=CHISQ.CONTINGENCY({10,20;30,40},)"), spilled("=CHISQ.CONTINGENCY({10,20;30,40})"));
  });
});

describe("isPerfectAssociation", () => {
  it("holds when each line across the longer side has one nonzero count and no line is empty", () => {
    [
      [
        [1, 0, 0, 0],
        [0, 3, 8, 8],
      ],
      [
        [1, 0],
        [0, 3],
        [0, 8],
        [0, 8],
      ],
      [
        [0, 2],
        [5, 0],
      ],
      [
        [1, 1, 0],
        [0, 0, 8],
      ],
      [
        [4, 0, 0],
        [0, 0, 9],
        [0, 6, 0],
      ],
    ].forEach((table) => assert.equal(isPerfectAssociation(table), true, JSON.stringify(table)));
  });
  it("fails for a stray count, an empty line, or no cells", () => {
    [
      [
        [1, 1, 0, 0],
        [0, 3, 8, 8],
      ],
      [
        [1, 0, 0],
        [0, 0, 0],
      ],
      [
        [0, 0, 0],
        [0, 3, 8],
      ],
      [
        [1, 1, 0],
        [0, 1, 8],
      ],
      [
        [1, 2],
        [3, 4],
      ],
      [],
      [[]],
    ].forEach((table) => assert.equal(isPerfectAssociation(table), false, JSON.stringify(table)));
  });
});

describe("PROPORTIONS.ZTEST's arguments", () => {
  const two = "=PROPORTIONS.ZTEST({15,25},{100,110}";

  it("reads statsmodels' words and FISHER.TEST's alike, in any case", () => {
    assert.equal(answer(`${two},"less")`), answer(`${two},"smaller")`));
    assert.equal(answer(`${two},"Greater")`), answer(`${two},"LARGER")`));
    assert.equal(answer(`${two},)`), answer(`${two},"two-sided")`));
    assert.equal(answer(`${two},"both")`), "#VALUE!");
    assert.equal(answer(`${two},NA())`), "#N/A");
  });

  it("reads two values from a range or array in either direction", () => {
    const fromRange = answer("=PROPORTIONS.ZTEST(A1:A2,B1:B2)", [
      [15, 25],
      [100, 110],
    ]);
    assert.ok(isClose(fromRange, Number(answer(`${two})`))));
    assert.ok(isClose(answer("=PROPORTIONS.ZTEST({15;25},{100,110})"), Number(fromRange)));
  });

  it("is #N/A for another number of values, #VALUE! for one that is not a number, an error the answer", () => {
    assert.equal(answer("=PROPORTIONS.ZTEST({15,25,3},{100,110,9})"), "#N/A");
    assert.equal(answer("=PROPORTIONS.ZTEST(15,100)"), "#N/A");
    assert.equal(answer('=PROPORTIONS.ZTEST({15,"x"},{100,110})'), "#VALUE!");
    assert.equal(
      answer("=PROPORTIONS.ZTEST(A1:A2,B1:B2)", [
        [15, "=1/0"],
        ["=NA()", 110],
      ]),
      "#DIV/0!",
    );
    assert.equal(
      answer("=PROPORTIONS.ZTEST(A1:A2,B1:B2)", [
        [15, 25],
        ["=NA()", 110],
      ]),
      "#N/A",
    );
  });

  it("is #NUM! for a count below 0 or past its trials, #DIV/0! for no trials or no variance", () => {
    ["{-1,25},{100,110}", "{101,25},{100,110}", "{1,2},{-5,110}"].forEach((pair) => assert.equal(answer(`=PROPORTIONS.ZTEST(${pair})`), "#NUM!", pair));
    ["{0,25},{0,110}", "{0,0},{100,110}", "{100,110},{100,110}"].forEach((pair) => assert.equal(answer(`=PROPORTIONS.ZTEST(${pair})`), "#DIV/0!", pair));
  });
});

// ---------------------------------------------------------------- generated tables

const baseSeed = Number(process.env["COUNT_TESTS_SEED"] ?? Date.now() % 1_000_000);
const CASES = 60;

const tableOf = (random: Random, rows: number, columns: number): number[][] => {
  const top = pick(random, [3, 10, 60, 900]);
  return Array.from({ length: rows }, () => Array.from({ length: columns }, () => Math.floor(random() * (top + 1))));
};
const arrayOf = (table: readonly number[][]): string => `{${table.map((row) => row.join(",")).join(";")}}`;
const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** Pearson's statistic of independence from its definition, with Yates' half step on a 2x2 table
 *  when asked; null where an expected count is 0. */
function pearson(table: readonly number[][], yates: boolean): number | null {
  const total = sum(table.flat());
  const columnTotals = (table[0] ?? []).map((_, c) => sum(table.map((row) => row[c] ?? 0)));
  const terms = table.flatMap((row) =>
    row.map((count, c) => {
      const expected = (sum(row) * (columnTotals[c] ?? 0)) / total;
      const gap = Math.max(0, Math.abs(count - expected) - (yates ? 0.5 : 0));
      return expected > 0 ? gap ** 2 / expected : Number.NaN;
    }),
  );
  return terms.some(Number.isNaN) ? null : sum(terms);
}

describe(`generated tables (seed ${baseSeed}; rerun with COUNT_TESTS_SEED=${baseSeed})`, () => {
  it("CHISQ.CONTINGENCY's statistic is Pearson's, its p CHISQ.DIST.RT's, and CRAMERS.V the root of its share", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach((_, index) => {
      const [rows, columns] = [pick(random, [2, 3, 4]), pick(random, [2, 3, 5])];
      const table = tableOf(random, rows, columns);
      const dof = (rows - 1) * (columns - 1);
      const yates = dof === 1;
      const summary = spilled(`=CHISQ.CONTINGENCY(${arrayOf(table)})`);
      const [v] = valuesOf([`=CRAMERS.V(${arrayOf(table)})`]);
      const expected = pearson(table, yates);
      const label = `case ${index} ${arrayOf(table)}`;
      if (expected === null) return assert.ok(summary[0]?.[0] === "#DIV/0!" && v === "#DIV/0!", label);
      assert.ok(isClose(summary[0]?.[1], expected, 1e-10, 1e-12), `${label} statistic ${String(summary[0]?.[1])} vs ${expected}`);
      const [p] = valuesOf([`=CHISQ.DIST.RT(${expected},${dof})`]);
      assert.ok(isClose(summary[1]?.[1], Number(p), 1e-8, 1e-14), `${label} p`);
      assert.equal(summary[2]?.[1], dof, label);
      const plain = pearson(table, false) ?? 0;
      assert.ok(isClose(v, Math.sqrt(plain / sum(table.flat()) / (Math.min(rows, columns) - 1)), 1e-10, 1e-12) && Number(v) <= 1, `${label} V`);
    });
  });

  it("an uncorrected 2x2 CHISQ.CONTINGENCY is the square of the two-sided PROPORTIONS.ZTEST of its rows", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach((_, index) => {
      const [[a = 0, b = 0] = [], [c = 0, d = 0] = []] = tableOf(random, 2, 2);
      const summary = spilled(`=CHISQ.CONTINGENCY({${a},${b};${c},${d}},FALSE)`);
      const [z] = valuesOf([`=PROPORTIONS.ZTEST({${a},${c}},{${a + b},${c + d}})`]);
      const label = `case ${index} {${a},${b};${c},${d}}`;
      if (typeof z === "string" || summary[0]?.[0] === "#DIV/0!") return assert.ok(typeof z === "string" && summary.length <= 1, `${label} ${String(z)}`);
      assert.ok(isClose(z, Number(summary[1]?.[1]), 1e-9, 1e-14), `${label}: ${String(z)} vs ${String(summary[1]?.[1])}`);
    });
  });

  it("PROPORTIONS.ZTEST's tails are NORM.S.DIST's of the pooled z, and add up", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: CASES }).forEach((_, index) => {
      const trials = [pick(random, [5, 40, 300, 5000]), pick(random, [5, 40, 300, 5000])];
      const [n1 = 1, n2 = 1] = trials;
      const [x1, x2] = [Math.floor(random() * (n1 + 1)), Math.floor(random() * (n2 + 1))];
      const pooled = (x1 + x2) / (n1 + n2);
      const z = (x1 / n1 - x2 / n2) / Math.sqrt(pooled * (1 - pooled) * (1 / n1 + 1 / n2));
      const call = `=PROPORTIONS.ZTEST({${x1},${x2}},{${n1},${n2}}`;
      const [two, less, greater, cdf] = valuesOf([`${call})`, `${call},"less")`, `${call},"greater")`, `=NORM.S.DIST(${z},TRUE)`]);
      const label = `case ${index} ${call}`;
      if (!Number.isFinite(z)) return assert.ok(two === "#DIV/0!" && less === "#DIV/0!", label);
      // z far out in a tail: its last bit, rounded differently here, moves the tail by about z² of it.
      assert.ok(isClose(less, Number(cdf), 1e-10, 1e-300), `${label} less`);
      assert.ok(isClose(Number(less) + Number(greater), 1, 1e-12) && isClose(two, 2 * Math.min(Number(less), Number(greater)), 1e-9, 1e-300), label);
    });
  });
});

describe(`generated tables (seed ${baseSeed}; rerun with COUNT_TESTS_SEED=${baseSeed})`, () => {
  it("MCNEMAR.TEST is twice BINOM.DIST's lower tail exact, and CHISQ.DIST.RT's of its statistic otherwise", () => {
    const random = seededRandom(baseSeed + 3);
    Array.from({ length: CASES }).forEach((_, index) => {
      const table = tableOf(random, 2, 2);
      const [b = 0, c = 0] = [table[0]?.[1], table[1]?.[0]];
      const formula = (flags: string): string => `=MCNEMAR.TEST(${arrayOf(table)}${flags})`;
      const [exact, corrected, plain, binomial] = valuesOf([
        formula(""),
        formula(",FALSE"),
        formula(",FALSE,FALSE"),
        `=BINOM.DIST(${Math.min(b, c)},${b + c},0.5,TRUE)`,
      ]);
      const label = `case ${index} ${arrayOf(table)}`;
      assert.ok(isClose(exact, Math.min(1, 2 * Number(binomial)), 1e-12, 1e-300), `${label} exact`);
      if (b + c === 0) return assert.ok(corrected === "#DIV/0!" && plain === "#DIV/0!", label);
      const [correctedP, plainP] = valuesOf([`=CHISQ.DIST.RT(${(Math.abs(b - c) - 1) ** 2 / (b + c)},1)`, `=CHISQ.DIST.RT(${(b - c) ** 2 / (b + c)},1)`]);
      assert.ok(isClose(corrected, Number(correctedP), 1e-12, 1e-300) && isClose(plain, Number(plainP), 1e-12, 1e-300), label);
    });
  });
});

const PERFECT_CASES = 2000;
const LARGEST_SIDE = 5;
const LARGEST_COUNT = 12;

/** A table with a random share of zero cells, so that perfect associations and empty lines both occur. */
const sparseTableOf = (random: Random): number[][] => {
  const [rows, columns, zeroShare] = [2 + Math.floor(random() * (LARGEST_SIDE - 1)), 2 + Math.floor(random() * (LARGEST_SIDE - 1)), random()];
  const cell = (): number => (random() < zeroShare ? 0 : 1 + Math.floor(random() * LARGEST_COUNT));
  return Array.from({ length: rows }, () => Array.from({ length: columns }, cell));
};

/** Whether Σ O²/(R·C) equals min(r, c) — Cramér's V exactly 1 — in exact rational arithmetic; null for an empty line. */
function isExactlyOne(table: readonly number[][]): boolean | null {
  const [rowTotals, columnTotals] = [table.map(sum), (table[0] ?? []).map((_, column) => sum(table.map((row) => row[column] ?? 0)))];
  if ([...rowTotals, ...columnTotals].includes(0)) return null;
  const share = table.flatMap((row, r) => row.map((count, c) => ({ top: BigInt(count) ** 2n, bottom: BigInt((rowTotals[r] ?? 0) * (columnTotals[c] ?? 0)) })));
  const total = share.reduce((so, term) => ({ top: so.top * term.bottom + term.top * so.bottom, bottom: so.bottom * term.bottom }), { top: 0n, bottom: 1n });
  return total.top === BigInt(Math.min(rowTotals.length, columnTotals.length)) * total.bottom;
}

describe(`generated sparse tables (seed ${baseSeed}; rerun with COUNT_TESTS_SEED=${baseSeed})`, () => {
  it("CRAMERS.V is exactly 1 when, and only when, exact arithmetic makes it 1; #DIV/0! for an empty line", () => {
    const random = seededRandom(baseSeed + 4);
    Array.from({ length: PERFECT_CASES }).forEach((_, index) => {
      const table = sparseTableOf(random);
      const [exact, label] = [isExactlyOne(table), `case ${index} ${arrayOf(table)}`];
      assert.equal(isPerfectAssociation(table), exact === true, label);
      const v = cramersV(table, false);
      assert.ok(exact === null ? v === DIV_ZERO_ERROR : (v === 1) === exact, `${label} ${String(v)}`);
    });
  });
});
