// Generated formulas of range chains nested in bracketed operands: left nests `((X):Y):Y`, the same inside a call, a
// group or the right of a chain, several side by side, with operands that are cells, sheets, spans of sheets, values,
// calls, signs, arrays and brackets left open; and the same with a bracket or `:` put in or taken out.

import { pick, type Random } from "./seededRandom.ts";

const ATOMS = [
  "A1",
  "B2",
  "C3",
  "$A$1",
  "A",
  "B",
  "1",
  "2",
  "XFE1",
  "Sheet2!A1",
  "'Jan:Mar'!B2",
  "Jan:Mar!A1",
  "5",
  '"t"',
  "#N/A",
  "TRUE",
  "x",
  "{1,2}",
  "{1:2}",
];
// Brackets that close outside the group they open in.
const OPEN_ATOMS = ["{1", "2}", "{A1:", "B2}"];
const CALLS = ["IF", "SUM", "INDEX", "CHOOSE", "OFFSET", "LET", "F", "LAMBDA(y,y)"];
const SIGNS = ["-", "+", "--"];
const JOINS = [":", ":", ":", " : ", "+", " ", "&", "%:", ","];
const SPACES = ["", " "];
const OPENINGS = ["SUM(", "A1:(", "ROWS(", "(", "-(", "IF(1,"];
const CLOSINGS = [")", "):B2", ")+1", "", "))"];
const SIDE_BY_SIDE = ["+", ",", ":", " "];
const CORRUPTIONS = ["(", ")", "{", "}", ":"];
const MOST_LEVELS = 12;
const MOST_JOINED = 3;
const MOST_ARGUMENTS = 3;
const MOST_SIDE_BY_SIDE = 4;
const OPEN_ATOM_SHARE = 0.3;
const INSERT_SHARE = 0.25;
const DELETE_SHARE = 0.15;
// Cumulative shares of the operand shapes: an atom, a group, a call, a signed operand, else an array.
const ATOM_BELOW = 0.25;
const GROUP_BELOW = 0.55;
const CALL_BELOW = 0.75;
const SIGNED_BELOW = 0.85;

const below = (random: Random, most: number): number => Math.floor(random() * most);

function atom(random: Random): string {
  return pick(random, random() < OPEN_ATOM_SHARE ? [...ATOMS, ...OPEN_ATOMS] : ATOMS);
}

function operand(random: Random, depth: number): string {
  const shape = random();
  if (depth <= 0 || shape < ATOM_BELOW) return atom(random);
  if (shape < GROUP_BELOW) return `(${pick(random, SPACES)}${expression(random, depth - 1)}${pick(random, SPACES)})`;
  if (shape < CALL_BELOW) {
    const callArguments = Array.from({ length: 1 + below(random, MOST_ARGUMENTS) }, () => expression(random, depth - 1));
    return `${pick(random, CALLS)}(${callArguments.join(",")})`;
  }
  if (shape < SIGNED_BELOW) return `${pick(random, SIGNS)}${operand(random, depth - 1)}`;
  return `{${expression(random, depth - 1)}}`;
}

function expression(random: Random, depth: number): string {
  const parts = [operand(random, depth)];
  Array.from({ length: below(random, MOST_JOINED + 1) }).forEach(() => parts.push(pick(random, JOINS), operand(random, depth)));
  return parts.join("");
}

/** `innermost` nested `levels` deep as the bracketed left operand of a chain ending in `right`: `((X):Y):Y`. */
const leftNest = (levels: number, innermost: string, right: string): string =>
  Array.from({ length: levels }).reduce<string>((inner) => `(${inner}):${right}`, innermost);

const randomNest = (random: Random, least: number): string => leftNest(least + below(random, MOST_LEVELS), operand(random, 2), operand(random, 1));

const SHAPES: readonly ((random: Random) => string)[] = [
  (random) => expression(random, 2 + below(random, MOST_JOINED + 1)),
  (random) => randomNest(random, 1),
  (random) => `${pick(random, OPENINGS)}${randomNest(random, 1)}${pick(random, CLOSINGS)}`,
  (random) => Array.from({ length: 2 + below(random, MOST_SIDE_BY_SIDE) }, () => randomNest(random, 0)).join(pick(random, SIDE_BY_SIDE)),
  (random) => `SUM(${leftNest(1 + below(random, MOST_LEVELS), expression(random, 2), expression(random, 1))})`,
];

function corrupted(formula: string, random: Random): string {
  const inserted = random() < INSERT_SHARE ? below(random, formula.length + 1) : -1;
  const withInsert = inserted === -1 ? formula : `${formula.slice(0, inserted)}${pick(random, CORRUPTIONS)}${formula.slice(inserted)}`;
  const deleted = random() < DELETE_SHARE ? below(random, withInsert.length) : -1;
  return deleted === -1 ? withInsert : `${withInsert.slice(0, deleted)}${withInsert.slice(deleted + 1)}`;
}

/** A generated formula body (no `=`) holding range chains nested in bracketed operands, as written. */
export const nestedChainFormula = (random: Random): string => pick(random, SHAPES)(random);

/** A generated formula body as `nestedChainFormula`, now and then with a bracket or `:` put in or taken out, which can
 *  leave tokens that a dropped bracket joins into one (`(A1:(B2)1)`). */
export const corruptedChainFormula = (random: Random): string => corrupted(nestedChainFormula(random), random);
