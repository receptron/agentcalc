// Generated formulas over TRUE / FALSE written in any case, numbers, text and #N/A, joined by every
// arithmetic and comparison operator, `&`, brackets, a sign and IF / AND / NOT / N, checked against a
// reference written from Excel's rules: beside an arithmetic operator a logical value is 1 / 0 and
// text written as a decimal number is that number (other text, hex included, #VALUE!); `&` writes TRUE / FALSE; a comparison
// orders number < text < logical, text without regard to case; the first error, left to right, is
// the answer. Cases whose answer the rules leave open are skipped: an error beside text that is no
// number, two errors inside AND, text as a condition, a negative number to a fractional power (an odd root), digits joined by a dash (Excel may read a date),
// a number joined as text unless it is an integer below 1E+15.
// A failure prints the seed; rerun one with BOOLEAN_ARITHMETIC_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import "../../src/engine/functions/index.ts";
import { cellAt } from "./cellAccess.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const GENERATED_CASES = 3000;
const MAX_DEPTH = 3;
const LEAF_CHANCE = 0.3;
const CLOSE_RELATIVE = 1e-9;
// Most generated formulas have an answer the rules decide; far fewer means the reference stopped deciding.
const MIN_DECIDED_SHARE = 0.75;
// Below this an integer's text is its digits. From it Excel's text keeps 15 significant digits, and from 1E+20 is
// in E notation (1E+20), where JavaScript's String() writes every digit, so the reference leaves such a join open.
const FIRST_ROUNDED_INTEGER = 1e15;

type Answer = number | string | boolean | { error: string };
const OPEN = Symbol("open");
type Reading = Answer | typeof OPEN;

type BinaryOperator = "+" | "-" | "*" | "/" | "^" | "&" | "=" | "<>" | "<" | ">" | "<=" | ">=";
type CallName = "IF" | "AND" | "NOT" | "N";
type Node =
  | { kind: "leaf"; text: string; value: Answer }
  | { kind: "binary"; operator: BinaryOperator; left: Node; right: Node }
  | { kind: "negation"; operand: Node }
  | { kind: "bracket"; inner: Node }
  | { kind: "call"; name: CallName; args: Node[] };

const COMPARISON_BINDING = 1;
const BINDING: Readonly<Record<BinaryOperator, number>> = { "=": 1, "<>": 1, "<": 1, ">": 1, "<=": 1, ">=": 1, "&": 2, "+": 3, "-": 3, "*": 4, "/": 4, "^": 5 };
const NEGATION_BINDING = 6;
const ATOM_BINDING = 7;
const OPERATORS: readonly BinaryOperator[] = ["+", "-", "*", "/", "^", "&", "=", "<>", "<", ">", "<=", ">="];
const ARGUMENT_COUNT: Readonly<Record<CallName, number>> = { IF: 3, AND: 2, NOT: 1, N: 1 };
const VALUE = { error: "#VALUE!" };
const DIV_ZERO = { error: "#DIV/0!" };
const NUM = { error: "#NUM!" };

const isError = (answer: Answer): answer is { error: string } => typeof answer === "object";

const anyCase = (random: Random, word: string): string => [...word].map((char) => (random() < 0.5 ? char.toLowerCase() : char)).join("");

function logicalLeaf(random: Random): Node {
  const word = pick(random, ["TRUE", "FALSE"]);
  return { kind: "leaf", text: anyCase(random, word), value: word === "TRUE" };
}

function leaf(random: Random): Node {
  const roll = random();
  if (roll < 0.45) return logicalLeaf(random);
  if (roll < 0.75) {
    const number = pick(random, [0, 1, 2, 3]);
    return { kind: "leaf", text: String(number), value: number };
  }
  if (roll < 0.95) {
    const text = pick(random, ["x", "2", "", "true"]);
    return { kind: "leaf", text: `"${text}"`, value: text };
  }
  return { kind: "leaf", text: "#N/A", value: { error: "#N/A" } };
}

function generate(random: Random, depth: number): Node {
  if (depth <= 0 || random() < LEAF_CHANCE) return leaf(random);
  const roll = random();
  const next = (): Node => generate(random, depth - 1);
  if (roll < 0.55) return { kind: "binary", operator: pick(random, OPERATORS), left: next(), right: next() };
  if (roll < 0.65) return { kind: "negation", operand: next() };
  if (roll < 0.75) return { kind: "bracket", inner: next() };
  const name = pick(random, ["IF", "AND", "NOT", "N"] as const);
  return { kind: "call", name, args: Array.from({ length: ARGUMENT_COUNT[name] }, next) };
}

const bindingOf = (node: Node): number => {
  if (node.kind === "binary") return BINDING[node.operator];
  return node.kind === "negation" ? NEGATION_BINDING : ATOM_BINDING;
};

/** The formula text that Excel parses back into `node`: brackets only where precedence needs them. */
function written(node: Node): string {
  if (node.kind === "leaf") return node.text;
  if (node.kind === "bracket") return `(${written(node.inner)})`;
  if (node.kind === "call") return `${node.name}(${node.args.map(written).join(",")})`;
  if (node.kind === "negation") return bindingOf(node.operand) < NEGATION_BINDING ? `-(${written(node.operand)})` : `-${written(node.operand)}`;
  const own = BINDING[node.operator];
  const left = bindingOf(node.left) < own ? `(${written(node.left)})` : written(node.left);
  const right = bindingOf(node.right) <= own ? `(${written(node.right)})` : written(node.right);
  return `${left}${node.operator}${right}`;
}

// JavaScript's Number() also reads hex, binary, octal and "Infinity", which Excel reads as no number.
const DECIMAL_TEXT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
// Digits joined by a dash ("1-2") may be a date to Excel's recogniser, which the reference does not model.
const DATE_LIKE_TEXT = /\d-\d/;

function textAsNumber(text: string): number | { error: string } | typeof OPEN {
  if (DATE_LIKE_TEXT.test(text)) return OPEN;
  return DECIMAL_TEXT.test(text.trim()) ? Number(text) : VALUE;
}

function asNumber(answer: Answer): number | { error: string } | typeof OPEN {
  if (isError(answer) || typeof answer === "number") return answer;
  if (typeof answer === "boolean") return Number(answer);
  return textAsNumber(answer);
}

function asText(answer: Answer): string | typeof OPEN {
  if (typeof answer === "boolean") return answer ? "TRUE" : "FALSE";
  if (typeof answer === "number") return Number.isInteger(answer) && Math.abs(answer) < FIRST_ROUNDED_INTEGER ? String(answer) : OPEN;
  return typeof answer === "string" ? answer : OPEN;
}

function power(base: number, exponent: number): Reading {
  if (base === 0 && exponent === 0) return NUM;
  if (base === 0 && exponent < 0) return DIV_ZERO;
  if (base < 0 && !Number.isInteger(exponent)) return OPEN;
  const result = base ** exponent;
  return Number.isFinite(result) ? result : NUM;
}

function arithmetic(operator: BinaryOperator, left: number, right: number): Reading {
  if (operator === "+") return left + right;
  if (operator === "-") return left - right;
  if (operator === "*") return left * right;
  if (operator === "/") return right === 0 ? DIV_ZERO : left / right;
  return power(left, right);
}

const rankOf = (answer: Answer): number => {
  if (typeof answer === "number") return 0;
  return typeof answer === "string" ? 1 : 2;
};

/** Negative, zero or positive as `left` sorts before, with or after `right`; open where the
 *  reference does not model Excel's collation (punctuation) or its 15-digit closeness. */
function ordering(left: Answer, right: Answer, equalityOnly: boolean): number | typeof OPEN {
  const gap = rankOf(left) - rankOf(right);
  if (gap !== 0) return gap;
  if (typeof left === "number" && typeof right === "number") {
    const close = left !== right && Math.abs(left - right) < CLOSE_RELATIVE * Math.max(1, Math.abs(left));
    return close ? OPEN : left - right;
  }
  if (typeof left === "string" && typeof right === "string") return textOrdering(left.toLowerCase(), right.toLowerCase(), equalityOnly);
  return Number(left) - Number(right);
}

function textOrdering(left: string, right: string, equalityOnly: boolean): number | typeof OPEN {
  if (left === right) return 0;
  if (!equalityOnly && /[^a-z0-9]/.test(left + right)) return OPEN;
  return left < right ? -1 : 1;
}

const OUTCOME: Readonly<Record<string, (order: number) => boolean>> = {
  "=": (order) => order === 0,
  "<>": (order) => order !== 0,
  "<": (order) => order < 0,
  ">": (order) => order > 0,
  "<=": (order) => order <= 0,
  ">=": (order) => order >= 0,
};

function compared(operator: BinaryOperator, left: Answer, right: Answer): Reading {
  const order = ordering(left, right, operator === "=" || operator === "<>");
  return order === OPEN ? OPEN : (OUTCOME[operator]?.(order) ?? OPEN);
}

function joined(left: Answer, right: Answer): Reading {
  const leftText = asText(left);
  const rightText = asText(right);
  return leftText === OPEN || rightText === OPEN ? OPEN : leftText + rightText;
}

function computed(operator: BinaryOperator, left: Answer, right: Answer): Reading {
  const leftNumber = asNumber(left);
  const rightNumber = asNumber(right);
  if (leftNumber === OPEN || rightNumber === OPEN) return OPEN;
  if (isError(leftNumber)) return leftNumber;
  return isError(rightNumber) ? rightNumber : arithmetic(operator, leftNumber, rightNumber);
}

/** Whether an error stands beside text that is not surely a number: which of the two Excel reports is left open. */
const errorBesideBadText = (left: Answer, right: Answer): boolean =>
  (isError(left) || isError(right)) && [left, right].some((side) => typeof side === "string" && typeof asNumber(side) !== "number");

function binary(operator: BinaryOperator, left: Answer, right: Answer): Reading {
  const isArithmetic = BINDING[operator] > BINDING["&"];
  if (isArithmetic && errorBesideBadText(left, right)) return OPEN;
  if (isError(left)) return left;
  if (isError(right)) return right;
  if (BINDING[operator] === COMPARISON_BINDING) return compared(operator, left, right);
  return operator === "&" ? joined(left, right) : computed(operator, left, right);
}

function logical(answer: Answer): boolean | { error: string } | typeof OPEN {
  if (isError(answer) || typeof answer === "boolean") return answer;
  return typeof answer === "number" ? answer !== 0 : OPEN;
}

function chosen(args: readonly Node[]): Reading {
  const [condition, whenTrue, whenFalse] = args;
  if (condition === undefined || whenTrue === undefined || whenFalse === undefined) return OPEN;
  const value = reference(condition);
  const reading = value === OPEN ? OPEN : logical(value);
  if (reading === OPEN || isError(reading)) return reading;
  return reference(reading ? whenTrue : whenFalse);
}

function numberOf(arg: Node | undefined): Reading {
  const value = arg === undefined ? OPEN : reference(arg);
  if (value === OPEN || isError(value)) return value;
  if (typeof value === "boolean") return Number(value);
  return typeof value === "number" ? value : 0;
}

function logicalCall(name: "AND" | "NOT", args: readonly Node[]): Reading {
  const readings = args.map(reference).map((value) => (value === OPEN ? OPEN : logical(value)));
  if (readings.includes(OPEN)) return OPEN;
  const errors = readings.filter((reading) => typeof reading === "object");
  if (errors.length > 1) return OPEN;
  const [firstError] = errors;
  if (firstError !== undefined) return firstError;
  return name === "NOT" ? !readings[0] : readings.every(Boolean);
}

function called(node: Extract<Node, { kind: "call" }>): Reading {
  if (node.name === "IF") return chosen(node.args);
  if (node.name === "N") return numberOf(node.args[0]);
  return logicalCall(node.name, node.args);
}

function negated(operand: Node): Reading {
  const value = reference(operand);
  if (value === OPEN) return OPEN;
  const number = asNumber(value);
  return number === OPEN || isError(number) ? number : -number;
}

/** What Excel answers for `node`, or OPEN where the rules above leave it open. */
function reference(node: Node): Reading {
  if (node.kind === "leaf") return node.value;
  if (node.kind === "bracket") return reference(node.inner);
  if (node.kind === "call") return called(node);
  if (node.kind === "negation") return negated(node.operand);
  const left = reference(node.left);
  const right = reference(node.right);
  return left === OPEN || right === OPEN ? OPEN : binary(node.operator, left, right);
}

function engineAnswer(formula: string): unknown {
  const sheet = new SpreadsheetEngine().calculate({ name: "S", data: [[{ v: formula }]] });
  return cellAt(sheet.data, 0, 0);
}

function agrees(actual: unknown, expected: Answer): boolean {
  if (isError(expected)) return actual === expected.error;
  if (typeof expected === "number" && typeof actual === "number") return Math.abs(actual - expected) <= CLOSE_RELATIVE * Math.max(1, Math.abs(expected));
  return actual === expected;
}

// Seeds whose formulas once exposed the reference reading hex text ("0x1") as a number.
const REGRESSION_SEEDS = [857, 1895, 200748];

function checkSeed(seed: number): void {
  const random = seededRandom(seed);
  const decided = Array.from({ length: GENERATED_CASES }, () => generate(random, MAX_DEPTH))
    .map((node): { formula: string; expected: Reading } => ({ formula: `=${written(node)}`, expected: reference(node) }))
    .flatMap(({ formula, expected }) => (expected === OPEN ? [] : [{ formula, expected }]));
  const replay = `seed ${seed} (rerun with BOOLEAN_ARITHMETIC_SEED=${seed})`;
  assert.ok(decided.length >= GENERATED_CASES * MIN_DECIDED_SHARE, `${replay}: only ${decided.length} cases decided`);
  const failures = decided.flatMap(({ formula, expected }) => {
    const actual = engineAnswer(formula);
    return agrees(actual, expected) ? [] : [`${formula}: ${String(actual)}, expected ${JSON.stringify(expected)}`];
  });
  assert.deepEqual(failures.slice(0, 5), [], replay);
}

describe("TRUE / FALSE in generated arithmetic, joins and comparisons", () => {
  it("answers as Excel's rules do", () => {
    checkSeed(Number(process.env["BOOLEAN_ARITHMETIC_SEED"] ?? Date.now() % 1_000_000));
  });

  it("answers as Excel's rules do on the regression seeds", () => {
    REGRESSION_SEEDS.forEach(checkSeed);
  });
});
