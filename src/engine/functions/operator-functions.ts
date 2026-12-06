/**
 * ADD, MINUS, MULTIPLY, DIVIDE, POW, EQ, NE, GT, GTE, LT, LTE, UMINUS, UNARY_PERCENT and UPLUS,
 * from Google Sheets. Each operand is evaluated, then the operator's own expression over them.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { renderOperand } from "../expressionText";
import { errorCodeOf, spreadsheetError } from "../spreadsheet-errors";
import { isFormulaError } from "../formulaError";
import type { CellValue } from "../types";
import { BINARY_OPERATOR_FUNCTIONS, UNARY_OPERATOR_FUNCTIONS, operatorExpression } from "./operator-functions-math";

const CATEGORY = "Operator";

const DESCRIPTIONS: Readonly<Record<string, [string, string]>> = {
  ADD: ["Returns the sum of two values; same as the + operator (Google Sheets)", "ADD(A2, A3)"],
  MINUS: ["Returns the difference of two values; same as the - operator (Google Sheets)", "MINUS(A2, A3)"],
  MULTIPLY: ["Returns the product of two values; same as the * operator (Google Sheets)", "MULTIPLY(A2, A3)"],
  DIVIDE: ["Returns one value divided by another; same as the / operator (Google Sheets)", "DIVIDE(A2, A3)"],
  POW: ["Returns a number raised to a power; same as POWER and the ^ operator (Google Sheets)", "POW(2, 5)"],
  EQ: ["TRUE when two values are equal; same as the = operator (Google Sheets)", "EQ(A2, A3)"],
  NE: ["TRUE when two values are not equal; same as the <> operator (Google Sheets)", "NE(A2, A3)"],
  GT: ["TRUE when the first value is greater; same as the > operator (Google Sheets)", "GT(A2, A3)"],
  GTE: ["TRUE when the first value is greater or equal; same as the >= operator (Google Sheets)", "GTE(A2, A3)"],
  LT: ["TRUE when the first value is less; same as the < operator (Google Sheets)", "LT(A2, A3)"],
  LTE: ["TRUE when the first value is less or equal; same as the <= operator (Google Sheets)", "LTE(A2, A3)"],
  UMINUS: ["Returns a number with its sign reversed; same as unary - (Google Sheets)", "UMINUS(A2)"],
  UNARY_PERCENT: ["Returns a value read as a percentage, UNARY_PERCENT(100) is 1; same as % (Google Sheets)", "UNARY_PERCENT(93)"],
  UPLUS: ["Returns its value unchanged; same as unary + (Google Sheets)", "UPLUS(-4)"],
};

/** An argument as an operand: a lone reference to a blank cell stays itself, so a comparison reads it
 *  as blank (`EQ(A1, "")`), one written empty is 0, an error is written as its literal so the operator
 *  decides which error wins, and anything else is its value. */
function operandOf(arg: string, context: FunctionContext): string {
  if (arg.trim() === "") return "0";
  if (context.isBlankReference?.(arg) === true) return arg.trim();
  const value = valueOrError(arg, context);
  return errorCodeOf(value) ?? renderOperand(value);
}

/** An argument's value, a failure it raises (`1/0`) read as its error value, as other functions read one. */
function valueOrError(arg: string, context: FunctionContext): CellValue {
  try {
    return context.evaluateFormula(arg);
  } catch (failure) {
    if (isFormulaError(failure)) return spreadsheetError(failure.display);
    throw failure;
  }
}

const operatorHandler =
  (arity: number): FunctionHandler =>
  (args, context) => {
    const operands = Array.from({ length: arity }, (_, index) => operandOf(requiredArg(context, args, index), context));
    const expression = operatorExpression(context.functionName, operands);
    if (expression === null) throw new Error(`${context.functionName} is not an operator function`);
    return context.evaluateFormula(expression);
  };

const uplusHandler: FunctionHandler = (args, context) => {
  const arg = requiredArg(context, args, 0);
  return arg.trim() === "" ? 0 : context.evaluateFormula(arg);
};

function register(name: string, arity: number, handler: FunctionHandler): void {
  const [description, example] = DESCRIPTIONS[name] ?? ["", ""];
  functionRegistry.register({ name, handler, minArgs: arity, maxArgs: arity, description, examples: [example], category: CATEGORY });
}

BINARY_OPERATOR_FUNCTIONS.forEach((name) => register(name, 2, operatorHandler(2)));
UNARY_OPERATOR_FUNCTIONS.forEach((name) => register(name, 1, operatorHandler(1)));
register("UPLUS", 1, uplusHandler);
