// Generated formulas that hold no spilled range reference and no `@` operator: references on three
// sheets, error values (`#N/A`, `Sheet2!#REF!`), and literals holding `#` and `@`, the characters a
// reader of `A1#` and `@A1` must leave alone everywhere else.

import { pick, type Random } from "./seededRandom.ts";

const GRID_ROWS = 6;
const COLUMN_LETTERS = "ABCDEF";
const MAX_DEPTH = 3;
const NUMBER_RANGE = 20;
const LEAF_SHARE = 0.3;
const OPERATOR_SHARE = 0.3;
const PERCENT_SHARE = 0.1;

const cell = (random: Random): string => `${pick(random, [...COLUMN_LETTERS])}${1 + Math.floor(random() * GRID_ROWS)}`;
const sheetPrefix = (random: Random): string => pick(random, ["", "", "", "Sheet2!", "'My Sheet'!"]);
const reference = (random: Random): string => `${sheetPrefix(random)}${pick(random, ["", "$"])}${cell(random)}`;
const range = (random: Random): string => `${sheetPrefix(random)}${cell(random)}:${cell(random)}`;

const LITERALS = ['"a#b"', '"#"', '"@x"', '"x@y.com"', '"A1#"', '"#N/A"', '""', '"q""#"'];
const ERRORS = ["#N/A", "#REF!", "#DIV/0!", "#VALUE!", "Sheet2!#REF!", "#NAME?"];

const leaf = (random: Random): string =>
  pick(random, [
    () => String(Math.floor(random() * NUMBER_RANGE)),
    () => reference(random),
    () => range(random),
    () => pick(random, LITERALS),
    () => pick(random, ERRORS),
    () => pick(random, ["TRUE", "FALSE"]),
  ])();

type Builder = (random: Random, inner: () => string) => string;

const CALLS: readonly Builder[] = [
  (r, e) => `SUM(${e()},${range(r)})`,
  (_r, e) => `IF(${e()},${e()},${e()})`,
  (r) => `SEQUENCE(${1 + Math.floor(r() * 3)},${1 + Math.floor(r() * 3)})`,
  (r) => `OFFSET(${reference(r)},${Math.floor(r() * 3)},${Math.floor(r() * 3)})`,
  (r) => `INDIRECT("${cell(r)}")`,
  (_r, e) => `CHOOSE(1,${e()},${e()})`,
  (_r, e) => `LET(x,${e()},x)`,
  (r) => `INDEX(${range(r)},1,1)`,
  (r) => `ROWS(${range(r)})`,
  (_r, e) => `ISREF(${e()})`,
  (_r, e) => `IFERROR(${e()},"#")`,
  (_r, e) => `CONCAT(${e()},"@")`,
  (_r, e) => `(${e()})`,
];

const OPERATORS = ["+", "-", "*", "/", "&", "=", ">", ":"];

/** An expression `depth` levels deep at most, holding no spilled range reference and no `@` operator. */
export function expression(random: Random, depth = 0): string {
  const inner = (): string => expression(random, depth + 1);
  if (depth >= MAX_DEPTH || random() < LEAF_SHARE) return leaf(random);
  if (random() < OPERATOR_SHARE) return `${inner()}${pick(random, OPERATORS)}${inner()}${random() < PERCENT_SHARE ? "%" : ""}`;
  return pick(random, CALLS)(random, inner);
}
