// Generated arithmetic with unary minus over values at Excel's zero-test threshold, and what Excel's rules
// answer for it (formulon subnormal_flush, subnormal_flush_ops): `*` and `/` flush a subnormal result to 0,
// `+` and `-` keep one, unary minus keeps a value from 0 up to below 2^-1026, the zero test (SIGN, IF) reads
// that range as zero. Shared by the generated tests of unary minus.

import { generalNumberText } from "../../src/engine/generalNumberText.ts";
import type { Random } from "./seededRandom.ts";

const SMALLEST_NORMAL = 2 ** -1022;
const ZERO_TEST_BELOW = 2 ** -1026;
const BIG = 2 ** 600;

/** The cells the formulas read, written as formulas so a subnormal value is stored as calculated. */
export const SIGNED_CELLS: readonly { formula: string | number; value: number }[] = [
  { formula: "=EXP(-720)", value: Math.exp(-720) },
  { formula: 0, value: 0 },
  { formula: 1, value: 1 },
  { formula: -1, value: -1 },
  { formula: "=2^-1022*(1+2^-4)-2^-1022", value: ZERO_TEST_BELOW },
  { formula: "=0-EXP(-720)", value: -Math.exp(-720) },
  { formula: "=2^-1022*(1+2^-5)-2^-1022", value: ZERO_TEST_BELOW / 2 },
  { formula: 3, value: 3 },
];

type Answer = number | string;
interface Built {
  text: string;
  answer: Answer;
}

const isError = (answer: Answer): answer is string => typeof answer === "string";
const finite = (value: number): Answer => (Number.isFinite(value) ? value : "#NUM!");
const flushed = (value: number): number => (Math.abs(value) < SMALLEST_NORMAL ? 0 : value);
const testsAsZero = (value: number): boolean => value >= 0 && value < ZERO_TEST_BELOW;
const negated = (answer: Answer): Answer => (isError(answer) || testsAsZero(answer) ? answer : -answer);

function applied(operator: string, left: Answer, right: Answer): Answer {
  if (isError(left)) return left;
  if (isError(right)) return right;
  if (operator === "+") return finite(left + right);
  if (operator === "-") return finite(left - right);
  if (operator === "*") return finite(flushed(left * right));
  return right === 0 ? "#DIV/0!" : finite(flushed(left / right));
}

function atom(random: Random): Built {
  const index = Math.floor(random() * (SIGNED_CELLS.length + 2));
  const cell = SIGNED_CELLS[index];
  if (cell !== undefined) return { text: `A${index + 1}`, answer: cell.value };
  return index === SIGNED_CELLS.length ? { text: "(2^600)", answer: BIG } : { text: "0.5", answer: 0.5 };
}

const MINUS_CHANCE = 0.45;
const GROUP_CHANCE = 0.25;
const BINARY_CHANCE = 0.5;
const OPERATORS = ["+", "-", "*", "/"];

function factor(random: Random, depth: number): Built {
  const roll = random();
  if (roll < MINUS_CHANCE) {
    const inner = factor(random, depth);
    return { text: `-${inner.text}`, answer: negated(inner.answer) };
  }
  if (roll < MINUS_CHANCE + GROUP_CHANCE && depth > 0) {
    const inner = signedExpression(random, depth - 1);
    return { text: `(${inner.text})`, answer: inner.answer };
  }
  return atom(random);
}

/** A generated expression of `depth` levels of brackets at most, with Excel's answer for it. `*` and `/` bind
 *  tighter than `+` and `-` only through brackets here: every binary operator is written inside its own. */
export function signedExpression(random: Random, depth: number): Built {
  const left = factor(random, depth);
  if (random() >= BINARY_CHANCE) return left;
  const operator = OPERATORS[Math.floor(random() * OPERATORS.length)] ?? "+";
  const right = factor(random, depth);
  return { text: `(${left.text}${operator}${right.text})`, answer: applied(operator, left.answer, right.answer) };
}

/** Ways a value is handed on before it is read again: through a name, a choosing call, a function and a lambda. */
const PASSING_ON: readonly ((text: string) => string)[] = [
  (text) => `LET(v,${text},v)`,
  (text) => `IF(TRUE,${text})`,
  (text) => `CHOOSE(1,${text})`,
  (text) => `SUM(${text})`,
  (text) => `MAP(${text},LAMBDA(v,v))`,
];

/** The formulas a generated expression is read in, each with Excel's answer. */
export function signedFormulas({ text, answer }: Built): [string, Answer][] {
  const zeroTested = (whenNumber: (value: number) => Answer): Answer => (isError(answer) ? answer : whenNumber(answer));
  const sign = zeroTested((value) => (testsAsZero(value) ? 0 : Math.sign(value)));
  const passedOn = PASSING_ON.map((wrap): [string, Answer] => [`=SIGN(${wrap(text)}+0)`, sign]);
  return [
    [`=(${text})*1`, zeroTested((value) => flushed(value))],
    [`=SIGN(${text})`, sign],
    ...passedOn,
    [`=IF(${text},1,2)`, zeroTested((value) => (testsAsZero(value) ? 2 : 1))],
    [`=${text}&""`, zeroTested((value) => generalNumberText(value))],
    [`=-${text}*2^600`, zeroTested((value) => finite(flushed(Number(negated(value)) * BIG)))],
  ];
}
