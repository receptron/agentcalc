// Generated formulas that often start and end with a string literal, with or without an unknown name
// in a place Excel evaluates. Numbers and text keep to operators that take them, so no error other than
// #NAME? can arise: Excel answers #NAME? exactly when a name is written.

import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { pick, type Random } from "./seededRandom.ts";

/** The cells the formulas read: B1 a number, C1 a text, D1 empty, E1 a logical. */
export const QUOTED_FORMULA_CELLS = [{ v: "" }, { v: 5 }, { v: "t" }, { v: "" }, { v: true }];

export const UNKNOWN_NAMES: readonly string[] = ["FOO", "BAR_X", "税率", "Q.R", "_ZZ"];

const LITERALS = ['"a"', '""', '"x y"', '"say ""hi"""', '"1"', '"A1"', '"FOO"', '"&"', '"\'"', '"2^2"'];
const NUMBERS = ["2", "0.5", "10", "B1", "D1", "E1", "1e2"];
const ARITHMETIC = ["+", "*", "-"];
const COMPARISONS = ["=", "<", ">=", "<>"];
const MAX_DEPTH = 2;
const QUOTED_ENDS_SHARE = 0.7;
const COMPARED_SHARE = 0.25;
const SPACED_SHARE = 0.3;
const NAME_AS_NUMBER_SHARE = 0.5;
const NAME_AS_TEXT_SHARE = 0.3;

/** A text written in the formula, with an unknown name somewhere inside when `name` is given. */
type Writer = (random: Random, depth: number, name: string | undefined) => string;

const spaced = (random: Random, operator: string): string => (random() < SPACED_SHARE ? ` ${operator} ` : operator);

/** Where in a list of operands the unknown name goes; -1 when there is none. */
const nameSlot = (random: Random, count: number, name: string | undefined): number => (name === undefined ? -1 : Math.floor(random() * count));

const numberOperand: Writer = (random, depth, name) => {
  if (name !== undefined && random() < NAME_AS_NUMBER_SHARE) return name;
  const choice = depth >= MAX_DEPTH ? 0 : Math.floor(random() * 6);
  if (choice === 1) return `-${numberOperand(random, depth + 1, name)}`;
  if (choice === 2) return `${numberOperand(random, depth + 1, name)}^2`;
  if (choice === 3) return `(${numberExpression(random, depth + 1, name)})`;
  if (choice === 4) return `LEN(${textExpression(random, depth + 1, name)})`;
  if (choice === 5) return `SUM(${numberExpression(random, depth + 1, name)},1)`;
  return name ?? pick(random, NUMBERS);
};

const textOperand: Writer = (random, depth, name) => {
  if (name !== undefined && random() < NAME_AS_TEXT_SHARE) return name;
  const choice = depth >= MAX_DEPTH ? 0 : Math.floor(random() * 5);
  if (choice === 1) return `UPPER(${textExpression(random, depth + 1, name)})`;
  if (choice === 2) return `TEXT(${numberExpression(random, depth + 1, name)},"0")`;
  if (choice === 3) return numberOperand(random, depth + 1, name);
  if (choice === 4 && name === undefined) return "C1";
  return name === undefined ? pick(random, LITERALS) : `${pick(random, LITERALS)}&${name}`;
};

/** Operands from `write`, the unknown name in one of them, joined by operators from `operators`. */
function chain(random: Random, depth: number, name: string | undefined, write: Writer, operators: readonly string[]): string {
  const count = 1 + Math.floor(random() * 3);
  const slot = nameSlot(random, count, name);
  const operands = Array.from({ length: count }, (_, index) => write(random, depth, index === slot ? name : undefined));
  return operands.reduce((written, operand) => `${written}${spaced(random, pick(random, operators))}${operand}`);
}

const numberExpression: Writer = (random, depth, name) => chain(random, depth, name, numberOperand, ARITHMETIC);
const textExpression: Writer = (random, depth, name) => chain(random, depth, name, textOperand, ["&"]);

/** A whole formula, most often `"…"&…&"…"`, perhaps one comparison at the top. */
export function quotedFormula(random: Random, name: string | undefined): string {
  const compared = random() < COMPARED_SHARE;
  const slot = nameSlot(random, compared ? 2 : 1, name);
  const body = textExpression(random, 0, slot === 0 ? name : undefined);
  const right = compared ? `${pick(random, COMPARISONS)}${textExpression(random, 0, slot === 1 ? name : undefined)}` : "";
  const wrapped = random() < QUOTED_ENDS_SHARE ? `${pick(random, LITERALS)}&${body}&${pick(random, LITERALS)}` : body;
  return `=${wrapped}${right}`;
}

/** The answer and every error message of `formula` in A1, beside the cells the generated formulas read. */
export function calculated(formula: string): { value: unknown; messages: string[] } {
  const row = QUOTED_FORMULA_CELLS.map((cell, column) => (column === 0 ? { v: formula } : cell));
  const sheet = new SpreadsheetEngine().calculate({ name: "S", data: [row] });
  return { value: sheet.data[0]?.[0], messages: sheet.errors.map((error) => error.error) };
}
