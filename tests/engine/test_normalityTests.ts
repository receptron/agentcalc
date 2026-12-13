// FRIEDMAN.TEST, JARQUEBERA.TEST and ANDERSON.TEST: against scipy.stats itself
// (tests/tools/generate_normality_tests_reference.py), against the argument rules, and over generated
// samples against references written here.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SpreadsheetEngine, type CellValue } from "../../src/engine/index.ts";
import { chiSquareUpper } from "../../src/engine/functions/distribution-families-math.ts";
import {
  andersonDarling,
  andersonStatistic,
  friedman,
  jarqueBera,
  roundHalfEven,
  type AndersonDistribution,
} from "../../src/engine/functions/normality-tests-math.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";

const RELATIVE_TOLERANCE = 1e-9;

interface ReferenceCase {
  fn: "FRIEDMAN.TEST" | "JARQUEBERA.TEST" | "ANDERSON.TEST";
  samples?: number[][];
  values?: number[];
  dist?: AndersonDistribution;
  statistic?: number | null;
  expected: number;
}

const isReferenceCase = (value: unknown): value is ReferenceCase => typeof value === "object" && value !== null && "fn" in value && "expected" in value;
const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/normality-tests-reference.json", import.meta.url), "utf8"));
const REFERENCE: ReferenceCase[] = Array.isArray(parsed) ? parsed.filter(isReferenceCase) : [];

const columnLetter = (index: number): string => String.fromCharCode("A".charCodeAt(0) + index);

/** The value of `formula` in the cell beside `columns`, each written down a column from A1. */
function answer(formula: (ranges: string[]) => string, columns: StoredCellValue[][]): CellValue {
  const height = Math.max(...columns.map((column) => column.length), 1);
  const ranges = columns.map((column, index) => `${columnLetter(index)}1:${columnLetter(index)}${column.length}`);
  const data = Array.from({ length: height }, (_, row) => [...columns.map((column) => ({ v: column[row] ?? "" })), { v: row === 0 ? formula(ranges) : "" }]);
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return sheet?.data[0]?.[columns.length] ?? "";
}

/** FRIEDMAN.TEST's p value, or its error. */
const friedmanP = (blocks: number[][]): CellValue => {
  const outcome = friedman(blocks);
  return isSpreadsheetErrorValue(outcome) ? outcome : outcome.pvalue;
};

const close = (actual: CellValue, expected: number, label: string, tolerance = RELATIVE_TOLERANCE): void => {
  const error = Math.abs(Number(actual) - expected) / Math.max(Math.abs(expected), 1);
  assert.ok(typeof actual === "number" && error <= tolerance, `${label}: ${String(actual)} vs ${expected}`);
};

function check(reference: ReferenceCase, label: string): void {
  if (reference.fn === "FRIEDMAN.TEST") {
    close(
      answer((ranges) => `=FRIEDMAN.TEST(${ranges.join(",")})`, reference.samples ?? []),
      reference.expected,
      label,
    );
    return;
  }
  const values = reference.values ?? [];
  if (reference.fn === "JARQUEBERA.TEST") {
    close(
      answer(([range]) => `=JARQUEBERA.TEST(${range})`, [values]),
      reference.expected,
      label,
    );
    return;
  }
  const dist = reference.dist ?? "norm";
  close(
    answer(([range]) => `=ANDERSON.TEST(${range},"${dist}")`, [values]),
    reference.expected,
    label,
  );
  const statistic = andersonStatistic(
    values.toSorted((a, b) => a - b),
    dist,
  );
  if (reference.statistic === null) assert.equal(statistic, Infinity, label);
  else close(statistic, reference.statistic ?? 0, `${label} statistic`);
}

describe("against scipy.stats", () => {
  REFERENCE.forEach((reference, index) => {
    it(`${reference.fn} case ${index}`, () => check(reference, `${reference.fn} case ${index}`));
  });
});

const SAMPLE = [4.1, 5.3, 3.8, 6.0, 5.1, 4.7, 5.9, 3.2, 4.4, 5.6, 4.9, 6.8];

describe("the argument rules", () => {
  it("defaults ANDERSON.TEST to the normal distribution, and reads the name in any case", () => {
    assert.equal(
      answer(([range]) => `=ANDERSON.TEST(${range})`, [SAMPLE]),
      answer(([range]) => `=ANDERSON.TEST(${range},"NORM")`, [SAMPLE]),
    );
    assert.equal(
      answer(([range]) => `=ANDERSON.TEST(${range},"gumbel")`, [SAMPLE]),
      "#VALUE!",
    );
  });

  it("skips blanks and text, and answers an error cell's error", () => {
    assert.equal(
      answer(([range]) => `=JARQUEBERA.TEST(${range})`, [[...SAMPLE, "", "x"]]),
      answer(([range]) => `=JARQUEBERA.TEST(${range})`, [SAMPLE]),
    );
    assert.equal(
      answer(([range]) => `=ANDERSON.TEST(${range})`, [[...SAMPLE, "=1/0"]]),
      "#DIV/0!",
    );
    assert.equal(
      answer(([range]) => `=JARQUEBERA.TEST(${range})`, [[...SAMPLE, "=NA()"]]),
      "#N/A",
    );
  });

  it("FRIEDMAN.TEST pairs by position, dropping a block with a blank or text, and answers #N/A for ranges of different sizes", () => {
    const [a, b, c] = [SAMPLE.slice(0, 6), SAMPLE.slice(6), SAMPLE.slice(3, 9)];
    assert.equal(
      answer(
        (ranges) => `=FRIEDMAN.TEST(${ranges.join(",")})`,
        [
          [...a, 1],
          [...b, ""],
          [...c, 2],
        ],
      ),
      answer((ranges) => `=FRIEDMAN.TEST(${ranges.join(",")})`, [a, b, c]),
    );
    assert.equal(
      answer((ranges) => `=FRIEDMAN.TEST(${ranges.join(",")})`, [a, b, [...c, 1]]),
      "#N/A",
    );
  });
});

describe("the argument rules", () => {
  it("answers #DIV/0! where scipy has no answer: no values, values that never vary, every block tied", () => {
    assert.equal(
      answer(([range]) => `=JARQUEBERA.TEST(${range})`, [[2, 2, 2]]),
      "#DIV/0!",
    );
    assert.equal(
      answer(([range]) => `=JARQUEBERA.TEST(${range})`, [["a", "b"]]),
      "#DIV/0!",
    );
    assert.equal(
      answer(([range]) => `=ANDERSON.TEST(${range})`, [[5]]),
      "#DIV/0!",
    );
    assert.equal(
      answer(([range]) => `=ANDERSON.TEST(${range},"expon")`, [[0, 0]]),
      "#DIV/0!",
    );
    assert.equal(
      answer(
        (ranges) => `=FRIEDMAN.TEST(${ranges.join(",")})`,
        [
          [1, 2],
          [1, 2],
          [1, 2],
        ],
      ),
      "#DIV/0!",
    );
    assert.equal(
      answer((ranges) => `=FRIEDMAN.TEST(${ranges.join(",")})`, [["x"], ["y"], ["z"]]),
      "#DIV/0!",
    );
  });
});

describe("the argument rules", () => {
  it("gives FRIEDMAN.TEST 1 where every treatment's rank sum is the same", () => {
    assert.equal(
      friedmanP([
        [1, 2, 3],
        [3, 2, 1],
        [2, 3, 1],
        [2, 1, 3],
        [1, 3, 2],
        [3, 1, 2],
      ]),
      1,
    );
    assert.equal(
      friedmanP([
        [0.1, 0.2, 0.3],
        [0.3, 0.2, 0.1],
      ]),
      1,
    );
  });

  it("answers #DIV/0! for fewer than three treatments, as scipy refuses them", () => {
    assert.equal(
      String(
        friedmanP([
          [1, 2],
          [2, 1],
        ]),
      ),
      "#DIV/0!",
    );
  });

  it("rounds the critical values half to even, as numpy's around", () => {
    assert.deepEqual([0.5, 1.5, 2.5, -0.5, -1.5, 2.4999, 2.5001].map(roundHalfEven), [0, 2, 2, -0, -2, 2, 3]);
  });

  it("answers #NUM! for a value below 0 under the exponential distribution", () => {
    assert.equal(
      answer(([range]) => `=ANDERSON.TEST(${range},"expon")`, [[1, 2, -0.5, 3]]),
      "#NUM!",
    );
  });

  it("keeps ANDERSON.TEST's p value between the table's ends, 0.15 for data that fits and 0.01 for data that does not", () => {
    assert.equal(andersonDarling([-1.2, -0.4, 0, 0.3, 0.8, 1.5, -0.7, 0.1], "norm"), 0.15);
    assert.equal(andersonDarling([...Array.from({ length: 30 }, () => 0), 1000], "norm"), 0.01);
  });
});

describe("the argument rules", () => {
  it("does not change with the data's scale", () => {
    const tiny = SAMPLE.map((value) => value * 2 ** -900);
    [jarqueBera, (values: number[]) => andersonDarling(values, "norm"), (values: number[]) => andersonDarling(values, "expon")].forEach((rule) =>
      assert.equal(rule(tiny), rule(SAMPLE)),
    );
  });
});

// ---------------------------------------------------------------- generated samples

const seed = Number(process.env["NORMALITY_TESTS_SEED"] ?? Date.now() % 1_000_000);
const GENERATED = 200;
const PROPERTY_TOLERANCE = 1e-9;

function generatedSample(random: Random, length: number): number[] {
  const whole = random() < 0.3;
  return Array.from({ length }, () => (whole ? Math.floor(random() * 5) : Math.round((random() * 20 - 5) * 100) / 100));
}

/** A value's mid-rank within its block, counted by comparison. */
const midRank = (row: number[], value: number): number => row.filter((other) => other < value).length + (row.filter((other) => other === value).length + 1) / 2;

/** Friedman's statistic as its textbook writes it: Σ over treatments of (Rⱼ − n(k+1)/2)², times
 *  12 / (n·k·(k+1)), over 1 − Σ(t³ − t) / (n·(k³ − k)), the ranks counted by comparing values. */
function textbookFriedman(blocks: number[][]): number {
  const [n, k] = [blocks.length, blocks[0]?.length ?? 0];
  const rankSums = Array.from({ length: k }, (_, j) => blocks.reduce((sum, row) => sum + midRank(row, row[j] ?? 0), 0));
  const spread = rankSums.reduce((sum, total) => sum + (total - (n * (k + 1)) / 2) ** 2, 0);
  const ties = blocks.reduce((sum, row) => sum + row.reduce((inner, value) => inner + (row.filter((other) => other === value).length ** 2 - 1), 0), 0);
  return chiSquareUpper(((12 / (n * k * (k + 1))) * spread) / (1 - ties / (n * (k * k * k - k))), k - 1);
}

describe(`generated samples (seed ${seed})`, () => {
  const random = seededRandom(seed);

  it("FRIEDMAN.TEST is the textbook statistic's chi-square tail", () => {
    Array.from({ length: GENERATED }).forEach(() => {
      const [n, k] = [1 + Math.floor(random() * 12), 3 + Math.floor(random() * 4)];
      const blocks = Array.from({ length: n }, () => generatedSample(random, k));
      const engine = friedmanP(blocks);
      const tied = blocks.every((row) => row.every((value) => value === row[0]));
      if (tied) assert.equal(String(engine), "#DIV/0!", `seed ${seed}`);
      else close(engine, textbookFriedman(blocks), `seed ${seed} ${JSON.stringify(blocks)}`, PROPERTY_TOLERANCE);
    });
  });

  it("JARQUEBERA.TEST is e^(−JB/2) of the statistic from the moments", () => {
    Array.from({ length: GENERATED }).forEach(() => {
      const values = generatedSample(random, 1 + Math.floor(random() * 40));
      const n = values.length;
      const mean = values.reduce((sum, v) => sum + v, 0) / n;
      const m = (power: number): number => values.reduce((sum, v) => sum + (v - mean) ** power, 0) / n;
      if (m(2) === 0) {
        assert.equal(String(jarqueBera(values)), "#DIV/0!", `seed ${seed}`);
        return;
      }
      const statistic = (n / 6) * (m(3) ** 2 / m(2) ** 3 + (m(4) / m(2) ** 2 - 3) ** 2 / 4);
      close(jarqueBera(values), Math.exp(-statistic / 2), `seed ${seed} ${JSON.stringify(values)}`, PROPERTY_TOLERANCE);
    });
  });

  it("ANDERSON.TEST lies between 0.01 and 0.15 and never rises as the statistic rises over samples of one size", () => {
    (["norm", "expon"] satisfies AndersonDistribution[]).forEach((dist) => {
      const samples = Array.from({ length: GENERATED }, () => generatedSample(random, 12).map((v) => Math.abs(v) + 0.01));
      const pairs = samples
        .map((values) => ({
          statistic: andersonStatistic(
            values.toSorted((a, b) => a - b),
            dist,
          ),
          p: andersonDarling(values, dist),
        }))
        .filter((pair): pair is { statistic: number; p: number } => typeof pair.p === "number")
        .toSorted((left, right) => left.statistic - right.statistic);
      pairs.forEach(({ p }, index) => {
        assert.ok(p >= 0.01 && p <= 0.15, `seed ${seed} ${dist}`);
        assert.ok(index === 0 || p <= (pairs[index - 1]?.p ?? 1), `seed ${seed} ${dist}`);
      });
    });
  });
});
