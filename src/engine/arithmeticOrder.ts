/**
 * An arithmetic expression calculated operator by operator, as Excel calculates it: the error it
 * fails with, or its number with each product and quotient below the smallest normal number flushed to 0.
 *
 * The evaluator runs an expression as JavaScript, which overflows to Infinity and gives NaN without
 * saying where. Excel answers each operator in turn, left operand first: a division by zero is
 * #DIV/0!, a result too large for a number #NUM!, and the first error met is the answer
 * (`=1/0+(-1)^0.5` is #DIV/0!; `=1E300*1E300` is #NUM!, even inside `=1/(1E300*1E300)`).
 *
 * The expression is the one handed to JavaScript: numbers, `+ - * /`, brackets, spaces and the power
 * call `__pow(base)(exponent)`. Anything else is not read, and the caller keeps its own answer.
 */

import { power } from "./math-ops";
import { flushedSubnormal } from "./subnormalFlush";
import { unaryMinus } from "./unaryMinus";
import { POWER_CALL } from "./powerOperator";
import { DIV_ZERO_ERROR, NUM_ERROR, SpreadsheetError, isSpreadsheetErrorValue } from "./spreadsheet-errors";

type Outcome = number | SpreadsheetError;

interface Cursor {
  text: string;
  at: number;
}

class Unreadable extends Error {}

const NUMBER_AT = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const SPACES_AT = / */y;

/** What `expr` answers operator by operator, Excel's way: the first error it fails with, or its
 *  number with each `*` and `/` result flushed; null when it is not an expression read here. */
export function arithmeticOutcome(expr: string): Outcome | null {
  const cursor: Cursor = { text: expr, at: 0 };
  try {
    const outcome = sum(cursor);
    skipSpaces(cursor);
    return cursor.at === expr.length ? outcome : null;
  } catch (error) {
    if (error instanceof Unreadable) return null;
    throw error;
  }
}

/** The first error `expr` fails with, or null when it has none or is not an expression read here. */
export function arithmeticError(expr: string): SpreadsheetError | null {
  const outcome = arithmeticOutcome(expr);
  return isSpreadsheetErrorValue(outcome) ? outcome : null;
}

function skipSpaces(cursor: Cursor): void {
  SPACES_AT.lastIndex = cursor.at;
  SPACES_AT.exec(cursor.text);
  cursor.at = SPACES_AT.lastIndex;
}

/** The operator at the cursor when it is one of `operators`, taken; otherwise undefined. */
function takeOperator(cursor: Cursor, operators: string): string | undefined {
  skipSpaces(cursor);
  const char = cursor.text[cursor.at];
  if (char === undefined || !operators.includes(char)) return undefined;
  cursor.at += 1;
  return char;
}

function expect(cursor: Cursor, char: string): void {
  if (takeOperator(cursor, char) === undefined) throw new Unreadable();
}

/** One operator over two operands already calculated, the left operand's error first. */
function applied(operator: string, left: Outcome, right: Outcome): Outcome {
  if (isSpreadsheetErrorValue(left)) return left;
  if (isSpreadsheetErrorValue(right)) return right;
  if (operator === "/" && right === 0) return DIV_ZERO_ERROR;
  const result =
    operator === "+" ? left + right : operator === "-" ? left - right : operator === "*" ? flushedSubnormal(left * right) : flushedSubnormal(left / right);
  return Number.isFinite(result) ? result : NUM_ERROR;
}

/** Operands joined by `operators`, left to right, each read by `operand`; `first` is the first one when already read.
 *  A loop, not a recursion, so a chain of thousands of operands reads in constant stack depth. */
function chain(cursor: Cursor, operators: string, operand: (cursor: Cursor) => Outcome, first: Outcome = operand(cursor)): Outcome {
  const read = { left: first, operator: takeOperator(cursor, operators) };
  while (read.operator !== undefined) {
    read.left = applied(read.operator, read.left, operand(cursor));
    read.operator = takeOperator(cursor, operators);
  }
  return read.left;
}

const sum = (cursor: Cursor): Outcome => chain(cursor, "+-", product);

const product = (cursor: Cursor): Outcome => chain(cursor, "*/", signed);

/** Signs before a primary, applied from the innermost out; read in a loop, so a run of thousands keeps the stack. */
function signed(cursor: Cursor): Outcome {
  const signs: string[] = [];
  for (let sign = takeOperator(cursor, "+-"); sign !== undefined; sign = takeOperator(cursor, "+-")) signs.push(sign);
  return signs.reduceRight<Outcome>((outcome, sign) => (sign === "-" && !isSpreadsheetErrorValue(outcome) ? unaryMinus(outcome) : outcome), primary(cursor));
}

function primary(cursor: Cursor): Outcome {
  skipSpaces(cursor);
  if (cursor.text.startsWith(POWER_CALL, cursor.at)) return powerCall(cursor);
  if (takeOperator(cursor, "(") !== undefined) return bracketed(cursor);
  NUMBER_AT.lastIndex = cursor.at;
  const [number] = NUMBER_AT.exec(cursor.text) ?? [];
  if (number === undefined) throw new Unreadable();
  cursor.at = NUMBER_AT.lastIndex;
  const value = Number(number);
  return Number.isFinite(value) ? value : NUM_ERROR;
}

function bracketed(cursor: Cursor): Outcome {
  const outcome = sum(cursor);
  expect(cursor, ")");
  return outcome;
}

/** POWER's rules over a base and an exponent already read, the base's error first. */
function powerOf(base: Outcome, exponent: Outcome): Outcome {
  if (isSpreadsheetErrorValue(base)) return base;
  return isSpreadsheetErrorValue(exponent) ? exponent : power(base, exponent);
}

/** How many power calls open at the cursor one inside the next's base (`__pow(__pow(…`), each taken with its `(`. */
function openedPowerCalls(cursor: Cursor): number {
  const opened = { count: 0 };
  while (cursor.text.startsWith(POWER_CALL, cursor.at)) {
    cursor.at += POWER_CALL.length;
    expect(cursor, "(");
    skipSpaces(cursor);
    opened.count += 1;
  }
  return opened.count;
}

/** The rest of a base bracket whose first operand is `first`, then the call's `(exponent)`: the call's value. */
function closedPowerCall(cursor: Cursor, first: Outcome): Outcome {
  const base = chain(cursor, "+-", product, chain(cursor, "*/", signed, first));
  expect(cursor, ")");
  expect(cursor, "(");
  return powerOf(base, bracketed(cursor));
}

/** `__pow(base)(exponent)`: POWER's rules, the base's error first. A chain `a^b^c` is written with each call the next
 *  one's base, so the calls opened in a row are read in a loop, innermost first, in constant stack depth. */
function powerCall(cursor: Cursor): Outcome {
  const opened = openedPowerCalls(cursor);
  const innermost = { value: closedPowerCall(cursor, signed(cursor)) };
  Array.from({ length: opened - 1 }).forEach(() => {
    innermost.value = closedPowerCall(cursor, innermost.value);
  });
  return innermost.value;
}
