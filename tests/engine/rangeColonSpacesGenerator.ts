// Generated formulas written twice: with spaces beside each range operator `:` between two references
// (`A1 : B2`, `B :D`, `2: 4`, `Sheet2!A1 :B2`, `INDEX(…) : C3`) and with those spaces left out. Everything
// else is the same in both: intersection spaces, spaces beside other operators, and text holding ` :`.

import { pick, type Random } from "./seededRandom.ts";

export interface SpacedFormula {
  /** The formula with spaces beside its range operators. */
  spaced: string;
  /** The same formula without them. */
  closed: string;
}

const GRID_ROWS = 6;
const COLUMN_LETTERS = "ABCDEF";
const MAX_DEPTH = 3;
const LEAF_SHARE = 0.35;
const NUMBER_RANGE = 20;
const COLON_SPACES = ["", "", " ", "  "];
const OPERATOR_SPACES = ["", " "];
const TEXTS = ['"1 :4"', '"A1 : B2"', '"12: 30"', '"x"'];

const both = (text: string): SpacedFormula => ({ spaced: text, closed: text });
const row = (random: Random): number => 1 + Math.floor(random() * GRID_ROWS);
const column = (random: Random): string => pick(random, [...COLUMN_LETTERS]);
const anchor = (random: Random): string => pick(random, ["", "", "$"]);
const sheetPrefix = (random: Random): string => pick(random, ["", "", "", "Sheet2!", "'My Sheet'!"]);

const cellEnd = (random: Random): string => `${anchor(random)}${column(random)}${anchor(random)}${row(random)}`;
type EndPair = (random: Random) => [string, string];
// Written ends, which a sheet name may qualify, and ends where a call stands for a cell, which it may not.
const WRITTEN_PAIRS: readonly EndPair[] = [
  (r) => [cellEnd(r), cellEnd(r)],
  (r) => [`${anchor(r)}${column(r)}`, `${anchor(r)}${column(r)}`],
  (r) => [`${anchor(r)}${row(r)}`, `${anchor(r)}${row(r)}`],
];
const CALL_PAIRS: readonly EndPair[] = [(r) => [`INDEX(A1:F6,${row(r)},1)`, cellEnd(r)], (r) => [cellEnd(r), `INDEX(A1:F6,${row(r)},2)`]];
const CALL_SHARE = 0.2;

/** One range, perhaps on another sheet, perhaps with spaces beside its `:`. */
export function spacedRange(random: Random): SpacedFormula {
  const byCall = random() < CALL_SHARE;
  const prefix = byCall ? "" : sheetPrefix(random);
  const [first, last] = pick(random, byCall ? CALL_PAIRS : WRITTEN_PAIRS)(random);
  const [before, after] = [pick(random, COLON_SPACES), pick(random, COLON_SPACES)];
  return { spaced: `${prefix}${first}${before}:${after}${last}`, closed: `${prefix}${first}:${last}` };
}

const leaf = (random: Random): SpacedFormula =>
  pick(random, [
    () => spacedRange(random),
    () => both(`${sheetPrefix(random)}${cellEnd(random)}`),
    () => both(String(Math.floor(random() * NUMBER_RANGE))),
    () => both(pick(random, TEXTS)),
  ])();

const joined = (parts: readonly (SpacedFormula | string)[]): SpacedFormula => ({
  spaced: parts.map((part) => (typeof part === "string" ? part : part.spaced)).join(""),
  closed: parts.map((part) => (typeof part === "string" ? part : part.closed)).join(""),
});

type Builder = (random: Random, inner: () => SpacedFormula) => SpacedFormula;

const BUILDERS: readonly Builder[] = [
  (_r, e) => joined(["SUM(", e(), ",", e(), ")"]),
  (r) => joined(["SUM(", spacedRange(r), " ", spacedRange(r), ")"]),
  (r) => joined(["ROWS(", spacedRange(r), ")"]),
  (r) => joined(["COLUMNS(", spacedRange(r), ")"]),
  (r) => joined(["IFERROR(", spacedRange(r), " ", spacedRange(r), ",0)"]),
  (_r, e) => joined(["(", e(), ")"]),
  (r, e) => joined([e(), pick(r, OPERATOR_SPACES), pick(r, ["+", "&", "*"]), pick(r, OPERATOR_SPACES), e()]),
  (r) => joined(["TIMEVALUE(", pick(r, TEXTS), ")"]),
];

/** A formula body (no leading `=`) `depth` levels deep at most. */
export function spacedExpression(random: Random, depth = 0): SpacedFormula {
  const inner = (): SpacedFormula => spacedExpression(random, depth + 1);
  if (depth >= MAX_DEPTH || random() < LEAF_SHARE) return leaf(random);
  return pick(random, BUILDERS)(random, inner);
}
