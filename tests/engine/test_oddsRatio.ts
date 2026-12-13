// ODDSRATIO and RELATIVERISK against scipy.stats.contingency's odds_ratio and relative_risk with their
// confidence intervals (the fixture written by tests/tools/generate_odds_ratio_reference.py), the
// argument rules, and properties over generated tables. Generated cases print their seed; rerun one
// with ODDS_RATIO_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { valuesOf } from "./formulaColumns.ts";
import { expectReferenceTables, expectTablesCover, isClose } from "./scipyReference.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { ODDS_RATIO_KINDS, oddsRatio, relativeRisk, sampleOddsRatio } from "../../src/engine/functions/odds-ratio-math.ts";
import type { CellValue } from "../../src/engine/types.ts";

const FIXTURE = "odds-ratio-reference.json";

describe("against scipy.stats.contingency", () => {
  it("spills every table of the fixture within 1e-9", () => {
    expectReferenceTables(FIXTURE);
  });

  it("covers both kinds, each alternative, RELATIVERISK and the infinite and NaN answers", () => {
    const parts = ['"conditional"', '"sample"', '"less"', '"greater"', '"two-sided"', "RELATIVERISK", "=ODDSRATIO({12,5;3,9})"];
    expectTablesCover(FIXTURE, parts, ["#NUM!", "#DIV/0!"]);
  });
});

const TABLE = [
  [12, 5],
  [3, 9],
];
const spill = (formula: string): CellValue[][] => spilledBeside(formula, TABLE);

describe("the spill", () => {
  it("is statistic, low and high, read from a range as from an array", () => {
    const fromRange = spill("=ODDSRATIO(A1:B2)");
    assert.deepEqual(
      fromRange.map(([label]) => label),
      ["statistic", "low", "high"],
    );
    assert.deepEqual(fromRange, spill("=ODDSRATIO({12,5;3,9})"));
    assert.ok(isClose(fromRange[0]?.[1], 6.654383368205619));
  });

  it("nests in INDEX like any table", () => {
    const [low] = valuesOf(['=INDEX(ODDSRATIO({12,5;3,9},"sample"),2,2)']);
    assert.ok(isClose(low, 1.352612429616645), String(low));
    const [risk] = valuesOf(["=INDEX(RELATIVERISK(12,17,3,12),1,2)"]);
    assert.ok(isClose(risk, 2.823529411764706), String(risk));
  });
});

describe("the arguments", () => {
  const cases: [string, string][] = [
    ["=ODDSRATIO({1,2,3;4,5,6})", "#N/A"],
    ['=ODDSRATIO({1,"a";3,4})', "#VALUE!"],
    ["=ODDSRATIO({1,-2;3,4})", "#NUM!"],
    ["=ODDSRATIO({1,2.5;3,4})", "#NUM!"],
    ['=ODDSRATIO({1,2;3,4},"odd")', "#VALUE!"],
    ['=ODDSRATIO({1,2;3,4},"sample",1)', "#NUM!"],
    ['=ODDSRATIO({1,2;3,4},"sample",0)', "#NUM!"],
    ['=ODDSRATIO({1,2;3,4},"sample",0.9,"sideways")', "#VALUE!"],
    ["=ODDSRATIO({1,#N/A;3,4})", "#N/A"],
    ["=ODDSRATIO({60000,0;0,60000})", "#NUM!"],
    ["=ODDSRATIO({9007199254740992,1;1,0})", "#NUM!"],
    ["=ODDSRATIO({2147483646,0;0,1})", "#NUM!"],
    ["=RELATIVERISK(18,17,3,12)", "#NUM!"],
    ["=RELATIVERISK(-1,17,3,12)", "#NUM!"],
    ["=RELATIVERISK(1,0,0,12)", "#NUM!"],
    ["=RELATIVERISK(1.5,17,3,12)", "#NUM!"],
    ["=RELATIVERISK(12,17,3,12,1.5)", "#NUM!"],
    ['=RELATIVERISK("a",17,3,12)', "#VALUE!"],
  ];
  cases.forEach(([formula, expected]) => {
    it(`${formula} is ${expected}`, () => {
      assert.deepEqual(valuesOf([`=INDEX(${formula.slice(1)},1,2)`])[0], expected);
    });
  });

  it("keeps the sample estimate for a table too large for the conditional one", () => {
    const [statistic] = valuesOf(['=INDEX(ODDSRATIO({60000,1;1,60000},"sample"),1,2)']);
    assert.equal(statistic, 60000 * 60000);
  });
});

const baseSeed = Number(process.env["ODDS_RATIO_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 60;
const MAX_COUNT = 60;
const LEVELS = { narrow: 0.8, wide: 0.99 };

const countOf = (random: Random): number => Math.floor(random() * MAX_COUNT) + 1;
const tableOf = (random: Random): number[] => [countOf(random), countOf(random), countOf(random), countOf(random)];
const twoSided = (confidence: number): { confidence: number; alternative: "two-sided" } => ({ confidence, alternative: "two-sided" });

describe(`generated tables (seed ${baseSeed}; rerun with ODDS_RATIO_SEED=${baseSeed})`, () => {
  it("hold the estimate inside its interval, and a narrower level's interval inside a wider one's", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const counts = tableOf(random);
      ODDS_RATIO_KINDS.forEach((kind) => {
        const [narrow, wide] = [oddsRatio(counts, kind, twoSided(LEVELS.narrow)), oddsRatio(counts, kind, twoSided(LEVELS.wide))];
        assert.ok(narrow.low <= narrow.statistic && narrow.statistic <= narrow.high, `${kind} ${counts.join()}`);
        assert.ok(wide.low <= narrow.low && narrow.high <= wide.high, `${kind} ${counts.join()}`);
      });
    });
  });

  it("invert the odds ratio and its interval when the rows swap", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const [a = 0, b = 0, c = 0, d = 0] = tableOf(random);
      ODDS_RATIO_KINDS.forEach((kind) => {
        const [first, swapped] = [oddsRatio([a, b, c, d], kind, twoSided(LEVELS.wide)), oddsRatio([c, d, a, b], kind, twoSided(LEVELS.wide))];
        assert.ok(isClose(first.statistic * swapped.statistic, 1, 1e-9), `${kind} ${[a, b, c, d].join()}`);
        assert.ok(isClose(first.low * swapped.high, 1, 1e-9) && isClose(first.high * swapped.low, 1, 1e-9), `${kind} ${[a, b, c, d].join()}`);
      });
      assert.equal(sampleOddsRatio([a, b, c, d]), (a * d) / (c * b));
    });
  });

  it("give a relative risk inside Katz's interval, the reciprocal when the groups swap", () => {
    forTrials(baseSeed + 2, TRIALS, (random) => {
      const [exposedTotal, controlTotal] = [countOf(random), countOf(random)];
      const exposed = { cases: Math.ceil(random() * exposedTotal), total: exposedTotal };
      const control = { cases: Math.ceil(random() * controlTotal), total: controlTotal };
      const [forward, backward] = [relativeRisk(exposed, control, LEVELS.wide), relativeRisk(control, exposed, LEVELS.wide)];
      assert.ok(forward.low <= forward.statistic && forward.statistic <= forward.high);
      assert.ok(isClose(forward.statistic * backward.statistic, 1, 1e-12) && isClose(forward.low * backward.high, 1, 1e-12));
    });
  });
});
