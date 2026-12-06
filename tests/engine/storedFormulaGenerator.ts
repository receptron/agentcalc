// Generated formulas typed the way people type them: names and references in any case, numbers as
// `.5`, `1.50` or `15E-1`, spaces before commas, a leading `+`, and string literals and quoted sheet
// names whose text looks like all of these, which the stored form must leave alone.

import { pick, type Random } from "./seededRandom.ts";

const MAX_DEPTH = 3;
const MAX_ARGUMENTS = 3;
const LEAF_SHARE = 0.4;
const UPPER_SHARE = 0.5;
const LEADING_PLUS_SHARE = 0.2;

/** `text` with each letter in a random case. */
export const anyCase = (random: Random, text: string): string =>
  [...text].map((char) => (random() < UPPER_SHARE ? char.toUpperCase() : char.toLowerCase())).join("");

const NUMBER_SPELLINGS: readonly (readonly string[])[] = [
  ["0.5", ".5", "0.50", "5e-1", "5E-1"],
  ["1", "1.0", "1.", "1e0", "01"],
  ["1.5", "1.50", "15e-1", "0.15E+1"],
  ["1000", "1e3", "1E+3", "1000.0"],
  ["0.01", ".01", "0.1e-1", "1E-2"],
  ["2.25", "2.250", "225e-2"],
  ["1e309", "1e3E+3", "1.5.5", "2.50a"],
];

const number = (random: Random): string => pick(random, pick(random, NUMBER_SPELLINGS));
const cellReference = (random: Random): string => anyCase(random, pick(random, ["a1", "$b$2", "c$3", "$a2", "b1:c2", "a:a", "a:b"]));
const sheetReference = (random: Random): string =>
  `${pick(random, ["", `${anyCase(random, "sheet1")}:`, "'My Sheet':"])}${pick(random, [anyCase(random, "sheet2"), anyCase(random, "sheet1"), "'My Sheet'", "'my sheet'"])}!${cellReference(random)}`;
const STRINGS = ['"abc"', '"Sum(a1)"', '"1.50 , x"', '"true"', '"#n/a"', '""', '"q""x"'];

const leaf = (random: Random): string =>
  pick(random, [
    () => number(random),
    () => cellReference(random),
    () => sheetReference(random),
    () => pick(random, STRINGS),
    () => anyCase(random, pick(random, ["true", "false", "#n/a", "#div/0!", "#value!"])),
  ])();

const separator = (random: Random): string => pick(random, [",", ",", " ,", ", ", "  ,"]);

function call(random: Random, depth: number): string {
  const name = anyCase(random, pick(random, ["sum", "max", "if", "concat", "abs", "iferror", "foo", "t.test"]));
  const count = 1 + Math.floor(random() * MAX_ARGUMENTS);
  const args = Array.from({ length: count }, () => expression(random, depth + 1));
  return `${name}(${args.reduce((joined, arg) => `${joined}${separator(random)}${arg}`)})`;
}

function letCall(random: Random, depth: number): string {
  const name = pick(random, ["x", "ab", "total"]);
  return `${anyCase(random, "let")}(${anyCase(random, name)},${expression(random, depth + 1)},${anyCase(random, name)}+1)`;
}

/** One expression, nested at most MAX_DEPTH calls deep. */
export function expression(random: Random, depth = 0): string {
  if (depth >= MAX_DEPTH || random() < LEAF_SHARE) return leaf(random);
  return pick(random, [call, letCall, (r: Random, d: number) => `${expression(r, d + 1)}${pick(r, ["+", " - ", "&", "*"])}${expression(r, d + 1)}`])(
    random,
    depth,
  );
}

/** A whole formula, `=` included, at times opened by a unary `+` before a number. */
export const typedFormula = (random: Random): string =>
  random() < LEADING_PLUS_SHARE ? `=+${number(random)}+${expression(random)}` : `=${expression(random)}`;
