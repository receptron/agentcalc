/**
 * Whether a drawing operand is written so that calculating it can neither fail nor overflow, whatever RAND() draws:
 * `SORT(sum)`, `INDEX(sum, 0)` or `INDEX(sum, 1)`, the sum built from `+`, `-` and `*` over RAND(), number literals no
 * larger than MAX_LITERAL, at most MAX_FACTORS of them, and at most one array constant of numbers, in brackets or not,
 * written in at most MAX_SUM_LENGTH characters.
 * A list of what is permitted: anything else, safe or not, is not. Pure.
 */
import { isWrittenArrayConstant, parseArrayConstant } from "./arrayExpression";
import { parseFunctionArgs } from "./expressionText";

// Small enough that no product of MAX_FACTORS literals, nor a sum of them, leaves the doubles.
const MAX_LITERAL = 1e15;
const MAX_FACTORS = 16;
// Room for MAX_FACTORS literals written out in full; a longer sum is refused before it is scanned, so the scan is short.
const MAX_SUM_LENGTH = 512;
const NUMBER = /^(?:\d+\.?\d*|\.\d+)(?:E[-+]?\d+)?/i;
const DRAW = /^RAND\(\s*\)/i;
const ARRAY = /^\{[^{}]*\}/;
const OPERATOR = /^[-+*]/;
const CALL = /^(SORT|INDEX)\((.*)\)$/is;
const WHOLE_ROWS = new Set(["0", "1"]);

interface Scan {
  literals: number;
  arrays: number;
  depth: number;
  expectsOperand: boolean;
}

/** The length of the operand token at the start of `rest`, counted into `scan`; 0 when there is none permitted. */
function operandLength(rest: string, scan: Scan): number {
  const number = NUMBER.exec(rest)?.[0];
  if (number !== undefined) {
    scan.literals += 1;
    return Math.abs(Number(number)) <= MAX_LITERAL ? number.length : 0;
  }
  const draw = DRAW.exec(rest)?.[0];
  if (draw !== undefined) return draw.length;
  const array = ARRAY.exec(rest)?.[0];
  const values = array === undefined || !isWrittenArrayConstant(array) ? null : parseArrayConstant(array);
  if (array === undefined || values === null || !values.flat().every((value) => typeof value === "number")) return 0;
  scan.arrays += 1;
  scan.literals += values.flat().length;
  return values.flat().every((value) => Math.abs(Number(value)) <= MAX_LITERAL) ? array.length : 0;
}

/** The length of the token at the start of `rest`, counted into `scan`; 0 when it is not permitted there. */
function tokenLength(rest: string, scan: Scan): number {
  if ((rest.startsWith("(") && scan.expectsOperand) || (rest.startsWith(")") && !scan.expectsOperand && scan.depth > 0)) {
    scan.depth += rest.startsWith("(") ? 1 : -1;
    return 1;
  }
  if (OPERATOR.test(rest) && (!scan.expectsOperand || rest[0] !== "*")) {
    scan.expectsOperand = true;
    return 1;
  }
  if (!scan.expectsOperand) return 0;
  scan.expectsOperand = false;
  return operandLength(rest, scan);
}

/** Whether `text` is a sum of the permitted tokens, every bracket closed and nothing left. */
function isPermittedSum(text: string): boolean {
  const scan: Scan = { literals: 0, arrays: 0, depth: 0, expectsOperand: true };
  const read = (rest: string): boolean => {
    if (rest === "") return true;
    const length = tokenLength(rest, scan);
    return length > 0 && read(rest.slice(length).trimStart());
  };
  return text.length <= MAX_SUM_LENGTH && read(text.trim()) && !scan.expectsOperand && scan.depth === 0 && scan.arrays <= 1 && scan.literals <= MAX_FACTORS;
}

/** Whether `operand` is `SORT(sum)` or `INDEX(sum, 0 or 1)` over a permitted sum. */
export function isSucceedingOperand(operand: string): boolean {
  const [, name, inner] = CALL.exec(operand.trim()) ?? [];
  if (name === undefined || inner === undefined) return false;
  const [sum, row, ...more] = parseFunctionArgs(inner);
  if (sum === undefined || more.length > 0 || !isPermittedSum(sum)) return false;
  return name.toUpperCase() === "SORT" ? row === undefined : WHOLE_ROWS.has(row?.trim() ?? "");
}
