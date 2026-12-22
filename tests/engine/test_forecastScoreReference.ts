// FORECAST.SCORE against utilsforecast's losses and DM.TEST against statsmodels' diebold_mariano_test over the
// series tests/tools/generate_forecast_score_reference.py drew: each number within a relative 1e-10 of the
// reference (the DM statistic within 1e-10 absolute near 0), #DIV/0! where the reference answers NaN and #NUM!
// where utilsforecast's score is infinite.

import assert from "node:assert/strict";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { describeReference, isCellList, isNumberList, pandasReference } from "./pandasReference.ts";

const METRICS = ["mase", "rmsse", "smape", "wape", "pinball", "coverage", "winkler"] as const;
type Metric = (typeof METRICS)[number];

/** A score, null for utilsforecast's NaN, "overflow" for its infinity. */
type Expected = number | null | "overflow";

interface ScoreCase {
  kind: "score";
  actual: number[];
  forecast: number[];
  lo: number[];
  hi: number[];
  train: (number | null)[];
  season: number;
  q: number;
  level: number;
  scores: Record<Metric, Expected>;
}

interface DmCase {
  kind: "dm";
  actual: number[];
  first: number[];
  second: number[];
  horizon: number;
  loss: string | number;
  harvey: boolean;
  answer: (number | null)[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isScoreTable = (value: unknown): value is Record<Metric, Expected> =>
  isRecord(value) && METRICS.every((metric) => typeof value[metric] === "number" || value[metric] === null || value[metric] === "overflow");

const isScoreCase = (value: unknown): value is ScoreCase =>
  isRecord(value) &&
  value["kind"] === "score" &&
  ["actual", "forecast", "lo", "hi"].every((key) => isNumberList(value[key])) &&
  isCellList(value["train"]) &&
  ["season", "q", "level"].every((key) => typeof value[key] === "number") &&
  isScoreTable(value["scores"]);

const isDmCase = (value: unknown): value is DmCase =>
  isRecord(value) &&
  value["kind"] === "dm" &&
  ["actual", "first", "second"].every((key) => isNumberList(value[key])) &&
  typeof value["horizon"] === "number" &&
  (typeof value["loss"] === "string" || typeof value["loss"] === "number") &&
  typeof value["harvey"] === "boolean" &&
  isCellList(value["answer"]);

const RELATIVE_TOLERANCE = 1e-10;
const STATISTIC_FLOOR = 1;

const close = (actual: CellValue | undefined, expected: number, floor: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.max(Math.abs(expected), floor);

/** The columns side by side from A1, a shorter one padded with blank cells. */
function columnsOf(columns: readonly (readonly (number | null)[])[]): StoredCellValue[][] {
  const length = Math.max(...columns.map((column) => column.length));
  return Array.from({ length }, (_, row) => columns.map((column) => column[row] ?? ""));
}

const answerOf = (formula: string, rows: StoredCellValue[][]): CellValue[][] => spilledBeside(formula, rows);

describeReference(
  "FORECAST.SCORE against utilsforecast",
  pandasReference("forecast-score-reference.json", isScoreCase),
  (each) => `${each.actual.length} points, ${each.train.length} trained, season ${each.season}`,
  (each) => {
    const rows = columnsOf([each.actual, each.forecast, each.lo, each.hi, each.train]);
    const n = each.actual.length;
    METRICS.forEach((metric) => {
      const interval = metric === "coverage" || metric === "winkler";
      const forecast = interval ? `C1:D${n}` : `B1:B${n}`;
      const q = metric === "winkler" ? each.level / 100 : each.q;
      const formula = `=FORECAST.SCORE(A1:A${n},${forecast},"${metric}",E1:E${each.train.length},${each.season},${q})`;
      const answer = answerOf(formula, rows)[0]?.[0];
      const expected = each.scores[metric];
      if (expected === null) assert.equal(answer, "#DIV/0!", formula);
      else if (expected === "overflow") assert.equal(answer, "#NUM!", formula);
      else assert.ok(close(answer, expected, Number.MIN_VALUE), `${formula}: ${String(answer)} vs ${expected}`);
    });
  },
);

describeReference(
  "DM.TEST against statsmodels",
  pandasReference("forecast-score-reference.json", isDmCase),
  (each) => `${each.actual.length} points, h ${each.horizon}, loss ${each.loss}, harvey ${each.harvey}`,
  (each) => {
    const n = each.actual.length;
    const loss = typeof each.loss === "string" ? `"${each.loss}"` : String(each.loss);
    const formula = `=DM.TEST(A1:A${n},B1:B${n},C1:C${n},${each.horizon},${loss},${each.harvey ? "TRUE" : "FALSE"})`;
    const cells = answerOf(formula, columnsOf([each.actual, each.first, each.second]));
    const answer = cells.map((row) => row[1]);
    const [statistic, pvalue, lags] = each.answer;
    if (statistic === null || statistic === undefined) {
      assert.deepEqual(cells, [["#DIV/0!"]], formula);
      return;
    }
    assert.ok(close(answer[0], statistic, STATISTIC_FLOOR), `${formula} statistic: ${String(answer[0])} vs ${statistic}`);
    assert.ok(typeof pvalue === "number" && close(answer[1], pvalue, Number.MIN_VALUE), `${formula} pvalue: ${String(answer[1])} vs ${pvalue}`);
    assert.equal(answer[2], lags, formula);
  },
);
