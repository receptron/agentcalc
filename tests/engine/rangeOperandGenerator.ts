// Generated ranges `<end>:<end>` whose ends are written references, calls answering a reference, calls
// answering a value, written values, or calls answering an error, placed where a function reads them,
// alone, or inside arithmetic and a join. Each end says what it is, so a test can say what Excel answers.

import { pick, type Random } from "./seededRandom.ts";

type EndKind = "reference" | "value" | "error";

interface RangeEnd {
  text: string;
  kind: EndKind;
  /** The cell a reference end names, written as a plain reference. */
  cell?: string;
  /** A value written as it is, not given by a call. */
  literal?: boolean;
}

export interface GeneratedRange {
  formula: string;
  first: RangeEnd;
  last: RangeEnd;
  /** The same formula with each reference end written as the cell it names; null when an end is no reference. */
  written: string | null;
}

const GRID_ROWS = 4;
const COLUMN_LETTERS = "ABC";
const VALUES = ["5", "2.5", "(5)", '"x"', "TRUE", '"B2"', "-1"];
const ERROR_CALLS = ["IF(TRUE,1/0)", "CHOOSE(1,NA())", "IFS(FALSE,A1)", "SWITCH(9,1,A1)"];
const SPACES = ["", "", " "];
const WRITTEN_REFERENCE_SHARE = 0.4;

const cell = (random: Random): string => `${pick(random, [...COLUMN_LETTERS])}${1 + Math.floor(random() * GRID_ROWS)}`;
const value = (random: Random): string => pick(random, VALUES);

const referenceCalls: readonly ((target: string, random: Random) => string)[] = [
  (target) => `IF(TRUE,${target})`,
  (target, random) => `IF(FALSE,${cell(random)},${target})`,
  (target, random) => `CHOOSE(2,${cell(random)},${target})`,
  (target) => `IFS(TRUE,${target})`,
  (target, random) => `SWITCH(2,1,${cell(random)},2,${target})`,
];

const valueCalls: readonly ((random: Random) => string)[] = [
  (random) => `IF(TRUE,${value(random)})`,
  (random) => `IF(A1>100,${cell(random)},${value(random)})`,
  (random) => `CHOOSE(1,${value(random)},${cell(random)})`,
  (random) => `IFS(TRUE,${value(random)})`,
  (random) => `SWITCH(1,1,${value(random)})`,
  (random) => `SUM(${cell(random)})`,
  (random) => `ABS(${value(random)})`,
];

const referenceEnd = (random: Random): RangeEnd => {
  const target = cell(random);
  const written = random() < WRITTEN_REFERENCE_SHARE;
  return { text: written ? target : pick(random, referenceCalls)(target, random), kind: "reference", cell: target };
};

/** One end of a range. */
const rangeEnd = (random: Random): RangeEnd =>
  pick(random, [
    () => referenceEnd(random),
    () => referenceEnd(random),
    (): RangeEnd => ({ text: pick(random, valueCalls)(random), kind: "value" }),
    (): RangeEnd => ({ text: value(random), kind: "value", literal: true }),
    (): RangeEnd => ({ text: pick(random, ERROR_CALLS), kind: "error" }),
  ])();

const PLACES: readonly ((range: string) => string)[] = [
  (range) => `SUM(${range})`,
  (range) => `ROWS(${range})`,
  (range) => `COUNTA(${range})`,
  (range) => range,
  (range) => `SUM(${range})+1`,
  (range) => `"z"&SUM(${range})`,
];

// Two written values are left out: `5:5` is a whole-row range, and `TRUE:TRUE` no reading of Excel's records.
const endAfter = (first: RangeEnd, random: Random): RangeEnd => {
  const last = rangeEnd(random);
  return first.literal === true && last.literal === true ? endAfter(first, random) : last;
};

/** A generated formula (no `=`) holding one range between two generated ends. */
export function generatedRange(random: Random): GeneratedRange {
  const first = rangeEnd(random);
  const last = endAfter(first, random);
  const place = pick(random, PLACES);
  const colon = `${pick(random, SPACES)}:${pick(random, SPACES)}`;
  const written = first.cell !== undefined && last.cell !== undefined ? place(`${first.cell}:${last.cell}`) : null;
  return { formula: place(`${first.text}${colon}${last.text}`), first, last, written };
}
