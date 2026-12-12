/**
 * A LAMBDA body read into an expression for DERIV.TEXT and TAYLOR, with Excel's precedence: comparison,
 * then + and -, then * and /, then ^ (left to right), then unary minus, which binds tightest (`-x^2` is
 * `(-x)^2`). A parameter is a variable; a cell reference or a name is a constant leaf kept as written.
 * Anything else (text, ranges, &, %, a function outside the supported set) is null, so the caller answers
 * #VALUE! rather than a derivative that is silently wrong. Pure.
 */

import { formulaTokens, isWhitespace, type FormulaToken } from "../formulaTokens";
import type { ArithmeticOperator, ComparisonOperator, Expr, ExprStore } from "./symbolic-expression";

const ONE_ARGUMENT: readonly [number, number] = [1, 1];
const ONE_ARGUMENT_FUNCTIONS = ["SIN", "COS", "TAN", "COT", "SEC", "CSC", "ASIN", "ACOS", "ATAN", "SINH", "COSH", "TANH", "ASINH", "ACOSH", "ATANH"];

/** The functions the rules know, with their fewest and most arguments. */
export const SUPPORTED_FUNCTIONS: Readonly<Record<string, readonly [number, number]>> = {
  EXP: [1, 1],
  LN: [1, 1],
  LOG: [1, 2],
  LOG10: [1, 1],
  SQRT: [1, 1],
  POWER: [2, 2],
  ABS: [1, 1],
  SIGN: [1, 1],
  IF: [2, 3],
  PI: [0, 0],
  ...Object.fromEntries(ONE_ARGUMENT_FUNCTIONS.map((name) => [name, ONE_ARGUMENT])),
};

// A body nested deeper than this, in brackets or as a tree, is refused, so no walk can overflow the stack.
const MAX_DEPTH = 200;
const COMPARISONS: readonly string[] = ["<=", ">=", "<>", "=", "<", ">"];
const PRODUCT_OPERATORS: readonly string[] = ["*", "/"];
const SUM_OPERATORS: readonly string[] = ["+", "-"];

class Unsupported extends Error {}

interface Cursor {
  tokens: FormulaToken[];
  at: number;
  depth: number;
  store: ExprStore;
  parameters: readonly string[];
}

const peek = (cursor: Cursor, ahead = 0): FormulaToken | undefined => cursor.tokens[cursor.at + ahead];

/** The operator at the cursor among `operators`, joining `<` `=` and the like into one, or null. */
function operatorAt(cursor: Cursor, operators: readonly string[]): string | null {
  const first = peek(cursor);
  if (first?.kind !== "other") return null;
  const second = peek(cursor, 1);
  const pair = second?.kind === "other" ? first.text + second.text : "";
  return [pair, first.text].find((text) => text !== "" && operators.includes(text)) ?? null;
}

function expect(cursor: Cursor, text: string): void {
  if (peek(cursor)?.text !== text) throw new Unsupported(text);
  cursor.at += 1;
}

/** A run of left-associative binary operators over operands read by `operand`. */
function leftAssociative(
  cursor: Cursor,
  operators: readonly string[],
  operand: (cursor: Cursor) => Expr,
  join: (operator: string, left: Expr, right: Expr) => Expr,
): Expr {
  // A loop, not recursion, so a long flat chain cannot overflow the stack; the tree's depth is what is capped.
  let joined = operand(cursor);
  let operator = operatorAt(cursor, operators);
  while (operator !== null) {
    cursor.at += operator.length;
    joined = join(operator, joined, operand(cursor));
    if (joined.depth > MAX_DEPTH) throw new Unsupported("depth");
    operator = operatorAt(cursor, operators);
  }
  return joined;
}

const isComparison = (text: string): text is ComparisonOperator => COMPARISONS.includes(text);
const isArithmetic = (text: string): text is ArithmeticOperator => [...SUM_OPERATORS, ...PRODUCT_OPERATORS, "^"].includes(text);

function arithmeticJoin(cursor: Cursor): (operator: string, left: Expr, right: Expr) => Expr {
  return (operator, left, right) => {
    if (!isArithmetic(operator)) throw new Unsupported(operator);
    return cursor.store.arithmetic(operator, left, right);
  };
}

function comparisonLevel(cursor: Cursor): Expr {
  if ((cursor.depth += 1) > MAX_DEPTH) throw new Unsupported("depth");
  const joined = leftAssociative(cursor, COMPARISONS, sumLevel, (operator, left, right) => {
    if (!isComparison(operator)) throw new Unsupported(operator);
    return cursor.store.comparison(operator, left, right);
  });
  cursor.depth -= 1;
  return joined;
}

const sumLevel = (cursor: Cursor): Expr => leftAssociative(cursor, SUM_OPERATORS, productLevel, arithmeticJoin(cursor));
const productLevel = (cursor: Cursor): Expr => leftAssociative(cursor, PRODUCT_OPERATORS, powerLevel, arithmeticJoin(cursor));
const powerLevel = (cursor: Cursor): Expr => leftAssociative(cursor, ["^"], prefixLevel, arithmeticJoin(cursor));

function prefixLevel(cursor: Cursor): Expr {
  const sign = operatorAt(cursor, SUM_OPERATORS);
  if (sign === null) return primary(cursor);
  cursor.at += 1;
  if ((cursor.depth += 1) > MAX_DEPTH) throw new Unsupported("depth");
  const operand = prefixLevel(cursor);
  cursor.depth -= 1;
  return sign === "-" ? cursor.store.negateNode(operand) : operand;
}

function primary(cursor: Cursor): Expr {
  const token = peek(cursor);
  if (token === undefined) throw new Unsupported("end");
  if (token.kind === "number") {
    cursor.at += 1;
    return cursor.store.number(Number(token.text));
  }
  if (token.text === "(") return bracketed(cursor);
  if (token.kind === "word" || token.kind === "sheet") return wordLed(cursor);
  throw new Unsupported(token.text);
}

function bracketed(cursor: Cursor): Expr {
  expect(cursor, "(");
  const inner = comparisonLevel(cursor);
  expect(cursor, ")");
  return inner;
}

/** A call, a parameter, or a constant leaf: a reference (`A1`, `$B$2`, `Sheet1!C3`) or a name. */
function wordLed(cursor: Cursor): Expr {
  const word = peek(cursor)?.text ?? "";
  cursor.at += 1;
  if (peek(cursor)?.text === "(") return called(cursor, word.toUpperCase());
  if (peek(cursor)?.text === "!") return sheetReference(cursor, word);
  if (peek(cursor)?.text === ":") throw new Unsupported("range");
  const parameter = cursor.parameters.find((name) => name.toUpperCase() === word.toUpperCase());
  return parameter === undefined ? cursor.store.constant(word) : cursor.store.variable(parameter);
}

function sheetReference(cursor: Cursor, sheet: string): Expr {
  expect(cursor, "!");
  const cell = peek(cursor);
  if (cell?.kind !== "word" || peek(cursor, 1)?.text === ":") throw new Unsupported("reference");
  cursor.at += 1;
  return cursor.store.constant(`${sheet}!${cell.text}`);
}

function called(cursor: Cursor, name: string): Expr {
  const arity = SUPPORTED_FUNCTIONS[name];
  if (arity === undefined) throw new Unsupported(name);
  expect(cursor, "(");
  const args = peek(cursor)?.text === ")" ? [] : argumentList(cursor, arity[1]);
  expect(cursor, ")");
  if (args.length < arity[0]) throw new Unsupported(name);
  return cursor.store.call(name, args);
}

/** Up to `most` comma-separated arguments; one more is refused before it is read, so the list stays short. */
function argumentList(cursor: Cursor, most: number): Expr[] {
  const args: Expr[] = [];
  const readOne = (): void => {
    if (args.length >= most) throw new Unsupported("argument");
    args.push(comparisonLevel(cursor));
  };
  readOne();
  while (peek(cursor)?.text === ",") {
    cursor.at += 1;
    readOne();
  }
  return args;
}

/** The body as an expression over `parameters`, or null when it uses anything the rules do not cover. */
export function parseBody(body: string, parameters: readonly string[], store: ExprStore): Expr | null {
  const tokens = formulaTokens(body).filter((token) => !isWhitespace(token));
  const cursor: Cursor = { tokens, at: 0, depth: 0, store, parameters };
  try {
    const expression = comparisonLevel(cursor);
    return cursor.at === tokens.length ? expression : null;
  } catch (error) {
    if (error instanceof Unsupported) return null;
    throw error;
  }
}
