// PERMUTATION.TEST, which Excel and Google Sheets do not have, against scipy.stats.permutation_test 1.18.1 (the
// fixture written by tests/tools/generate_permutation_reference.py): exact tests bit for bit through the rules
// and through the sheet, random ones statistically; the arguments both ways; and generated properties. The
// generated cases print their seed; rerun one with PERMUTATION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { seededRandom } from "./seededRandom.ts";
import {
  choose,
  exactDistribution,
  nextCombination,
  permutationPValue,
  randomSplit,
  splitBy,
  type Alternative,
  type PairStatistic,
} from "../../src/engine/functions/permutation-math.ts";
import { uniformStream } from "../../src/engine/functions/random-math.ts";
import { isRecord } from "../../src/engine/guards.ts";
import type { CellValue } from "../../src/engine/types.ts";

const ALTERNATIVES: Alternative[] = ["two-sided", "less", "greater"];
const STATISTIC_CLOSE = 1e-12;
/** The engine's random p value may sit this many standard errors (of its own and scipy's estimates) from scipy's. */
const STANDARD_ERRORS = 4.5;
const RESAMPLES = 9999;
const EXACT_ALWAYS = 50000;

const mean = (values: number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
const median = (values: number[]): number => {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
};
/** The fixture's statistics, written in TypeScript: scipy's numpy lambdas. */
const STATISTICS: Record<string, PairStatistic> = {
  mean: (a, b) => mean(a) - mean(b),
  median: (a, b) => median(a) - median(b),
  spread: (a, b) => Math.max(...a) - Math.min(...b),
};

interface ExactCase {
  x: number[];
  y: number[];
  answers: Record<string, Record<string, [number, number]>>;
}
interface RandomCase {
  x: number[];
  y: number[];
  statistic: string;
  alternative: string;
  observed: number;
  pvalue: number;
}
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((each) => typeof each === "number");
const isExactCase = (value: unknown): value is ExactCase => isRecord(value) && isNumbers(value["x"]) && isNumbers(value["y"]) && isRecord(value["answers"]);
const isRandomCase = (value: unknown): value is RandomCase =>
  isRecord(value) && isNumbers(value["x"]) && typeof value["statistic"] === "string" && typeof value["pvalue"] === "number";

const exactCases = referenceCases("permutation-reference.json", isExactCase);
const LAMBDAS: Record<string, string> = { mean: "", median: "LAMBDA(a,b,MEDIAN(a)-MEDIAN(b))", spread: "LAMBDA(a,b,MAX(a)-MIN(b))" };

/** The p value of the rules over every split, as the sheet takes it when resamples cover them all. */
function exactP(x: number[], y: number[], statistic: PairStatistic, alternative: Alternative): [number, number] {
  const pooled = [...x, ...y];
  const values = exactDistribution(pooled, x.length, choose(pooled.length, x.length, EXACT_ALWAYS), statistic);
  const observed = statistic(x, y);
  assert.ok(Array.isArray(values) && typeof observed === "number");
  return [observed, permutationPValue(values, observed, alternative, true)];
}

describe("PERMUTATION.TEST's rules against scipy's exact test", () => {
  exactCases.forEach((each, index) => {
    it(`case ${index}: ${each.x.length} and ${each.y.length} values`, () => {
      Object.entries(each.answers).forEach(([name, byAlternative]) =>
        ALTERNATIVES.forEach((alternative) => {
          const [statistic, pvalue] = byAlternative[alternative] ?? [Number.NaN, Number.NaN];
          const rule = STATISTICS[name];
          assert.ok(rule !== undefined, name);
          const [observed, p] = exactP(each.x, each.y, rule, alternative);
          assert.ok(Math.abs(observed - statistic) <= STATISTIC_CLOSE * Math.max(1, Math.abs(statistic)), `${name}: ${observed} vs ${statistic}`);
          assert.equal(p, pvalue, `${name} ${alternative}`);
        }),
      );
    });
  });
});

const rowsOf = (x: number[], y: number[]): (number | string)[][] =>
  Array.from({ length: Math.max(x.length, y.length) }, (_slot, row) => [x[row] ?? "", y[row] ?? ""]);
/** What the sheet spills for the arguments after the two ranges, the data in A and B. */
const sheetAnswer = (x: number[], y: number[], rest: string): CellValue[][] => {
  const height = Math.max(x.length, y.length);
  return spilledBeside(`=PERMUTATION.TEST(A1:A${height},B1:B${height}${rest})`, rowsOf(x, y));
};

describe("PERMUTATION.TEST in the sheet against scipy", () => {
  it("is the issue's sample: statistic -1.25, exact two-sided p 0.590521 (all 12870 splits)", () => {
    const [x, y] = [
      [1, 3, 4, 6, 8, 9, 11, 12],
      [2, 5, 4, 9, 7, 12, 10, 15],
    ];
    assert.deepEqual(sheetAnswer(x, y, ",,,12870"), [
      ["statistic", -1.25],
      ["pvalue", 0.5905205905205905],
    ]);
    assert.deepEqual(sheetAnswer(x, y, ',LAMBDA(a,b,MEDIAN(a)-MEDIAN(b)),"two-sided",12870'), [
      ["statistic", -1],
      ["pvalue", 0.8360528360528361],
    ]);
  });

  it("gives scipy's exact answers for every statistic and alternative on the smaller fixture cases", () => {
    exactCases
      .filter((each) => choose(each.x.length + each.y.length, each.x.length, EXACT_ALWAYS) <= 500)
      .forEach((each) =>
        Object.entries(each.answers).forEach(([name, byAlternative]) =>
          ALTERNATIVES.forEach((alternative) => {
            const lambda = LAMBDAS[name] ?? "";
            const [statistic = Number.NaN, pvalue] = byAlternative[alternative] ?? [];
            const [first, second] = sheetAnswer(each.x, each.y, `,${lambda},"${alternative}",${EXACT_ALWAYS}`);
            assert.ok(Math.abs(Number(first?.[1]) - statistic) <= STATISTIC_CLOSE * Math.max(1, Math.abs(statistic)), `${name}`);
            assert.equal(second?.[1], pvalue, `${JSON.stringify(each.x)} ${name} ${alternative}`);
          }),
        ),
      );
  });

  it("comes within a few standard errors of scipy's p when the splits are too many to enumerate", () => {
    const fixture = randomCasesOf();
    assert.ok(fixture.length > 0);
    fixture.forEach((each) => {
      const [, second] = sheetAnswer(each.x, each.y, `,${LAMBDAS[each.statistic] ?? ""},"${each.alternative}"`);
      const p = Number(second?.[1]);
      const spread = Math.sqrt((each.pvalue * (1 - each.pvalue)) / RESAMPLES + 1 / RESAMPLES ** 2) * 2;
      assert.ok(Math.abs(p - each.pvalue) <= STANDARD_ERRORS * spread + 1 / RESAMPLES, `${each.statistic} ${each.alternative}: ${p} vs scipy ${each.pvalue}`);
    });
  });
});

/** The fixture's random cases. */
function randomCasesOf(): RandomCase[] {
  const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/permutation-reference.json", import.meta.url), "utf8"));
  const random: unknown = isRecord(parsed) ? parsed["random"] : undefined;
  return Array.isArray(random) ? random.filter(isRandomCase) : [];
}

describe("PERMUTATION.TEST's arguments", () => {
  const x = [1, 3, 4, 6];
  const y = [2, 5, 4, 9];
  it("defaults to the difference of means, two-sided, 9999 resamples and seed 0", () => {
    assert.deepEqual(sheetAnswer(x, y, ""), sheetAnswer(x, y, ',,"two-sided",9999,0'));
    assert.deepEqual(sheetAnswer(x, y, ""), sheetAnswer(x, y, ",LAMBDA(a,b,AVERAGE(a)-AVERAGE(b))"));
    assert.deepEqual(sheetAnswer(x, y, ',,"GREATER"'), sheetAnswer(x, y, ',,"greater"'));
  });

  it("is the same for the same seed and differs for another, once the splits are random", () => {
    const [big, other] = [Array.from({ length: 12 }, (_slot, at) => at * 1.5), Array.from({ length: 12 }, (_slot, at) => at + 2)];
    assert.deepEqual(sheetAnswer(big, other, ",,,500,3"), sheetAnswer(big, other, ",,,500,3"));
    assert.notDeepEqual(sheetAnswer(big, other, ",,,500,3"), sheetAnswer(big, other, ",,,500,4"));
  });

  it("answers #NUM! for resamples or a seed out of range, #VALUE! for an unknown alternative or a statistic that is not a number", () => {
    ["0", "50001"].forEach((resamples) => assert.deepEqual(sheetAnswer(x, y, `,,,${resamples}`)[0], ["#NUM!"]));
    ["-1", "4294967296"].forEach((seed) => assert.deepEqual(sheetAnswer(x, y, `,,,10,${seed}`)[0], ["#NUM!"]));
    assert.deepEqual(sheetAnswer(x, y, ',,"both"')[0], ["#VALUE!"]);
    assert.deepEqual(sheetAnswer(x, y, ',LAMBDA(a,b,"text")')[0], ["#VALUE!"]);
    assert.deepEqual(sheetAnswer(x, y, ",5")[0], ["#VALUE!"]);
  });

  it("takes the default means as AVERAGE does near the largest number, and a difference too large for a number as #NUM!", () => {
    const huge = [1e308, 1e308];
    assert.deepEqual(sheetAnswer(huge, huge, ",,,6"), sheetAnswer(huge, huge, ",LAMBDA(a,b,AVERAGE(a)-AVERAGE(b)),,6"));
    assert.deepEqual(sheetAnswer(huge, huge, ",,,6"), [
      ["statistic", 0],
      ["pvalue", 1],
    ]);
    assert.deepEqual(sheetAnswer(huge, [-1e308, -1e308], ",,,6")[0], ["#NUM!"]);
  });

  it("answers the statistic's error, the data's first error, and #DIV/0! under two numbers in a sample", () => {
    assert.deepEqual(sheetAnswer(x, y, ",LAMBDA(a,b,1/0)")[0], ["#DIV/0!"]);
    assert.deepEqual(
      spilledBeside("=PERMUTATION.TEST(A1:A2,B1:B2)", [
        [1, "=NA()"],
        [2, 3],
      ])[0],
      ["#N/A"],
    );
    assert.deepEqual(
      spilledBeside("=PERMUTATION.TEST(A1:A2,B1:B2)", [
        [1, 2],
        [2, "x"],
      ])[0],
      ["#DIV/0!"],
    );
  });
});

describe("PERMUTATION.TEST's pieces", () => {
  it("counts splits as C(n, k), stopping past the limit", () => {
    assert.equal(choose(16, 8, EXACT_ALWAYS), 12870);
    assert.equal(choose(5, 0, 10), 1);
    assert.equal(choose(40, 20, EXACT_ALWAYS), EXACT_ALWAYS + 1);
  });

  it("walks combinations in itertools order and splits the pooled data by them", () => {
    assert.deepEqual(nextCombination([0, 1], 4), [0, 2]);
    assert.deepEqual(nextCombination([0, 3], 4), [1, 2]);
    assert.equal(nextCombination([2, 3], 4), null);
    assert.deepEqual(splitBy([10, 20, 30, 40], [1, 3]), [
      [20, 40],
      [10, 30],
    ]);
  });

  it("clips p at 1, adds scipy's +1 to random splits, and counts ties within 100 ulps", () => {
    assert.equal(permutationPValue([0, 0, 0], 0, "two-sided", true), 1);
    assert.equal(permutationPValue([5, 6], 1, "greater", false), 1);
    assert.equal(permutationPValue([5, 6], 1, "less", false), 1 / 3);
    assert.equal(permutationPValue([1 + 50 * Number.EPSILON], 1, "less", true), 1);
  });

  it("keeps every value of the pooled data in a random split, over generated samples (seed printed)", () => {
    const seed = Number(process.env["PERMUTATION_SEED"] ?? Date.now() % 1_000_000);
    console.log(`PERMUTATION_SEED=${seed}`);
    const random = seededRandom(seed);
    Array.from({ length: 100 }, () => {
      const pooled = Array.from({ length: 2 + Math.floor(random() * 30) }, () => Math.round(random() * 20));
      const size = 1 + Math.floor(random() * (pooled.length - 1));
      const [first, second] = randomSplit(pooled, size, uniformStream(Math.floor(random() * 2 ** 32)));
      assert.equal(first.length, size, `seed ${seed}`);
      assert.deepEqual(
        [...first, ...second].toSorted((a, b) => a - b),
        pooled.toSorted((a, b) => a - b),
        `seed ${seed}`,
      );
      const p = permutationPValue(pooled, pooled[0] ?? 0, ALTERNATIVES[Math.floor(random() * 3)] ?? "less", random() < 0.5);
      assert.ok(p > 0 && p <= 1, `seed ${seed}: p ${p}`);
    });
  });
});
