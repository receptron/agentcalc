// FINDPEAKS against scipy.signal.find_peaks over the series tests/tools/generate_findpeaks_reference.py
// drew: each peak's position, value and prominence exactly, and #CALC! where scipy finds none.

import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { describeReference, isNumberList, pandasReference } from "./pandasReference.ts";

interface Filters {
  height?: number;
  distance?: number;
  prominence?: number;
}

interface PeaksCase {
  shape: string;
  values: number[];
  filters: Filters;
  peaks: number[][];
  tie_order: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isFilters = (value: unknown): value is Filters => isRecord(value) && Object.values(value).every((each) => typeof each === "number");

const isPeaksCase = (value: unknown): value is PeaksCase =>
  isRecord(value) &&
  typeof value["shape"] === "string" &&
  isNumberList(value["values"]) &&
  isFilters(value["filters"]) &&
  Array.isArray(value["peaks"]) &&
  value["peaks"].every(isNumberList) &&
  typeof value["tie_order"] === "string";

/** The formula over the values down column A, the filters left out where the case has none. */
const filter = (value: number | undefined): string => (value === undefined ? "" : String(value));

const formula = ({ values, filters }: PeaksCase): string => {
  return `=FINDPEAKS(A1:A${values.length},${filter(filters.height)},${filter(filters.distance)},${filter(filters.prominence)})`;
};

describeReference(
  "FINDPEAKS against scipy",
  pandasReference("findpeaks-reference.json", isPeaksCase),
  (each) => `${each.shape}, ${each.values.length} values, ${JSON.stringify(each.filters)}${each.tie_order === "stable" ? ", ties stable" : ""}`,
  (each) => {
    const answer = spilledBeside(
      formula(each),
      each.values.map((value) => [value]),
    );
    assert.deepEqual(answer, each.peaks.length === 0 ? [["#CALC!"]] : each.peaks);
  },
);
