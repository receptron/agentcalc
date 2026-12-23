// CUMINC and GRAY.TEST against the samples tests/tools/generate_cuminc_reference.py drew and checked against
// scikit-survival, lifelines and R cmprsk: ties between causes and with censorings, durations of 0, causes that are
// not consecutive or never happen, groups with no event, emptied risk sets. Numbers at a relative 1e-9.

import assert from "node:assert/strict";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { assertTableAgrees, closeToPandas, describeReference, isCellList, isNumberList, pandasReference } from "./pandasReference.ts";

type Cell = number | string | null;

const UNDEFINED = "#DIV/0!";

interface CumincCase {
  durations: number[];
  codes: number[];
  groups: (number | string)[];
  cause: number;
  cuminc: Cell[][];
  cuminc_groups: Cell[][];
  gray: number[] | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isLabels = (value: unknown): value is (number | string)[] => isCellList(value) && value.every((cell) => cell !== null);
const isRows = (value: unknown): value is Cell[][] => Array.isArray(value) && value.every(isCellList);

const isCumincCase = (value: unknown): value is CumincCase =>
  isRecord(value) &&
  isNumberList(value["durations"]) &&
  isNumberList(value["codes"]) &&
  isLabels(value["groups"]) &&
  typeof value["cause"] === "number" &&
  isRows(value["cuminc"]) &&
  isRows(value["cuminc_groups"]) &&
  (value["gray"] === null || isNumberList(value["gray"]));

const reference = pandasReference("cuminc-reference.json", isCumincCase);

const HEADER = ["time", "at_risk", "events", "competing", "cumulative_incidence", "variance", "lower_95", "upper_95"];

const sheetOf = (each: CumincCase): StoredCellValue[][] => each.durations.map((duration, at) => [duration, each.codes[at] ?? "", each.groups[at] ?? ""]);
const answerOf = (each: CumincCase, formula: string): CellValue[][] => spilledBeside(formula, sheetOf(each));
const range = (each: CumincCase, column: string): string => `${column}1:${column}${each.durations.length}`;

/** A null bound is one log(-log F) cannot give: #DIV/0!. */
const agrees = (actual: CellValue | undefined, expected: Cell): boolean => {
  if (expected === null) return actual === UNDEFINED;
  return typeof expected === "number" ? typeof actual === "number" && closeToPandas(actual, expected) : actual === expected;
};

describeReference(
  "CUMINC against scikit-survival, lifelines and cmprsk",
  reference,
  (each) => `${each.durations.length} subjects, cause ${each.cause}`,
  (each) => {
    const columns = `${range(each, "A")},${range(each, "B")},${each.cause}`;
    assertTableAgrees(answerOf(each, `=CUMINC(${columns})`), [HEADER, ...each.cuminc], agrees);
    assertTableAgrees(answerOf(each, `=CUMINC(${columns},${range(each, "C")})`), [["group", ...HEADER], ...each.cuminc_groups], agrees);
  },
);

describeReference(
  "GRAY.TEST against cmprsk's cuminc Tests",
  reference,
  (each) => `${each.durations.length} subjects, cause ${each.cause}`,
  (each) => {
    const answer = answerOf(each, `=GRAY.TEST(${range(each, "A")},${range(each, "B")},${range(each, "C")},${each.cause})`);
    if (each.gray === null) {
      assert.deepEqual(answer, [[UNDEFINED]]);
      return;
    }
    assertTableAgrees(
      answer,
      [
        ["chisq", ...each.gray.slice(0, 1)],
        ["pvalue", ...each.gray.slice(1, 2)],
        ["df", ...each.gray.slice(2)],
      ],
      agrees,
    );
  },
);
