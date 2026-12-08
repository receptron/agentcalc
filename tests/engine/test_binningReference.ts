// CUT and QCUT against pandas itself, over the columns tests/tools/generate_binning_reference.py drew:
// each value's bin code (labels FALSE) exactly, "#N/A" where pandas writes NaN, and an error wherever
// pandas raises.

import assert from "node:assert/strict";
import { isSpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { describeColumnReference, isCellList, pandasReference } from "./pandasReference.ts";

interface BinningCase {
  values: (number | null)[];
  function: "CUT" | "QCUT";
  bins: number | number[];
  right?: boolean;
  expected: (number | string)[] | "error";
}

const isBinningCase = (value: unknown): value is BinningCase =>
  typeof value === "object" && value !== null && "values" in value && isCellList(value.values) && "function" in value && "bins" in value && "expected" in value;

const reference = pandasReference("binning-reference.json", isBinningCase);

const binsText = (bins: number | number[]): string => (Array.isArray(bins) ? `{${bins.join(",")}}` : String(bins));

/** The formula pandas' call corresponds to, with the codes asked for. */
function formulaOf(each: BinningCase): (range: string) => string {
  const side = each.function === "CUT" ? `,${each.right === false ? "FALSE" : "TRUE"}` : "";
  return (range) => `=${each.function}(${range},${binsText(each.bins)},FALSE${side})`;
}

describeColumnReference("CUT and QCUT against pandas", reference, formulaOf, (answers, each) => {
  if (each.expected === "error") assert.ok(answers.length === 1 && isSpreadsheetError(answers[0]), JSON.stringify(answers));
  else assert.deepEqual(answers, each.expected);
});
