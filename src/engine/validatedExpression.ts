/**
 * Running an arithmetic, comparison or `&` expression a formula has been rewritten into, once its
 * characters are checked, with Excel's error for a failure.
 */
import type { CellValue } from "./types";
import type { SpreadsheetError } from "./spreadsheet-errors";
import { concatOperands, concatToSum, joinedOperands } from "./concatPrecedence";
import { isSafeArithmetic, separateRepeatedSigns } from "./translateFormula";
import { stripOuterParens } from "./outerParens";
import { divZeroError, unknownError, propagatedError, isFormulaError, type FormulaError } from "./formulaError";
import { POWER_CALL, powerOperator } from "./powerOperator";
import { CUT_CALL, JOIN_CALL, joinOperator } from "./joinOperator";
import { cutToTextCap } from "./textLengthCap";
import { arithmeticOutcome } from "./arithmeticOrder";
import { snappedAtRoot } from "./rootSnap";
import { isSafeConcatExpression } from "./expressionText";
import { withoutNegativeZero } from "./negativeZero";
import { isLoneLiteral } from "./stringLiterals";
import type { EvaluatorContext } from "./evaluatorContext";

/** What an arithmetic expression answers operator by operator (`=1/0+(-1)^0.5` is #DIV/0!,
 *  `=1E300*1E300` #NUM!, `=EXP(-720)*1` 0), or `fallback` when it is not one arithmeticOutcome reads. */
function orderedAnswer(jsExpr: string, fallback: number | FormulaError): number {
  return outcomeAnswer(arithmeticOutcome(jsExpr) ?? fallback);
}

/** A number, or the error thrown as the formula error it stands for. */
function outcomeAnswer(outcome: number | FormulaError | SpreadsheetError): number {
  if (typeof outcome === "number") return outcome;
  if (isFormulaError(outcome)) throw outcome;
  throw outcome.code === "#DIV/0!" ? divZeroError() : propagatedError(outcome.code);
}

/** A cell formula's answer, its outermost `+`/`-` snapped where it cancels (rootSnap.ts); `expr` is the whole
 *  formula with every value written in. A part of a formula is answered as it is. */
function answeredAtRoot(expr: string, value: CellValue, context: EvaluatorContext): CellValue {
  const atRoot = context.rootEvaluation !== undefined && typeof value === "number" && isSafeArithmetic(expr);
  return atRoot ? snappedAtRoot(expr, value) : value;
}

type Compiled = (power: typeof powerOperator, join: typeof joinOperator, cut: typeof cutToTextCap) => unknown;

/** The expression as a function of the engine's calls; throws JavaScript's SyntaxError where it does not parse. */
function compiled(jsExpr: string): Compiled {
  // eslint-disable -- sonarjs/code-eval
  const run: unknown = new Function(POWER_CALL, JOIN_CALL, CUT_CALL, `return (${separateRepeatedSigns(jsExpr)})`);
  if (!isCompiled(run)) throw unknownError();
  return run;
}

const isCompiled = (value: unknown): value is Compiled => typeof value === "function";

/** Run `new Function` on an expression the callers have already gated with a
 *  character allowlist. A JS parse/eval failure becomes #ERROR! — a genuinely
 *  broken formula that used to be swallowed into a bare string (#2359). A number
 *  answer is taken operator by operator, which JavaScript's Infinity and NaN do
 *  not tell apart: a division by zero is #DIV/0!, an overflow #NUM!, the first one met wins. */
function evalValidatedExpression(jsExpr: string): CellValue {
  const ordered = arithmeticOutcome(jsExpr);
  // Where the expression is arithmetic read here, its answer is this one whatever JavaScript makes of it, and a chain
  // of thousands of operators would pass JavaScript's parser's nesting depth.
  if (ordered !== null) return withoutNegativeZero(outcomeAnswer(ordered));
  let result: unknown;
  try {
    result = compiled(jsExpr)(powerOperator, joinOperator, cutToTextCap);
  } catch (error) {
    if (isFormulaError(error)) return withoutNegativeZero(orderedAnswer(jsExpr, error));
    throw unknownError();
  }
  if (typeof result === "number") return withoutNegativeZero(orderedAnswer(jsExpr, Number.isFinite(result) ? result : divZeroError()));
  if (typeof result === "string" || typeof result === "boolean") return result;
  throw unknownError();
}

/** A `&` expression joined with Excel's precedence, or null when it holds no `&` or its structure
 *  is not safe to run. The STRUCTURE is validated with literals masked — a literal may hold any
 *  character, so masking is what lets `=A1&"!"` and escaped operands through while still
 *  rejecting a genuinely unsafe expression. Numbers and booleans join too (`=A1&B1` with two
 *  numbers is "23", not 5), so a `&` is enough; the expression need not hold a quoted string. */
function evaluateConcat(expr: string): CellValue | null {
  if (!expr.includes("&")) return null;
  const joined = joinedOperands(expr);
  const result = joined === null ? concatToSum(expr) : null;
  if (joined === null ? !isSafeConcatExpression(result ?? "") : !joined.every(isSafeConcatExpression)) return null;
  // An arithmetic operand answers like an expression of its own: 1/0 is #DIV/0!.
  concatOperands(expr).filter(isSafeArithmetic).forEach(evalValidatedExpression);
  return joined === null ? evalValidatedExpression(result ?? "") : joinedTexts(joined);
}

/** The operands' texts, each run on its own, joined left to right with each join cut to the cap as `&` cuts it. One
 *  run per operand keeps a chain of thousands within JavaScript's parser, which a single nested join passes. Every
 *  operand is parsed before any runs, so a join that does not parse is #ERROR! before an operand's own error, as the
 *  single join was. */
function joinedTexts(operands: readonly string[]): string {
  operands.filter((operand) => arithmeticOutcome(operand) === null).forEach(parsedOrUnknown);
  return operands.map((operand) => String(evalValidatedExpression(operand))).reduce((joined, text) => cutToTextCap(joined + text), "");
}

function parsedOrUnknown(jsExpr: string): void {
  try {
    compiled(jsExpr);
  } catch {
    throw unknownError();
  }
}

const BOOLEAN_OPERAND = /^\(*\s*(true|false)\s*\)*$/i;

/** One side of a comparison as a value, or null when it is not one this evaluator can read — the
 *  whole formula then comes back as its text, as it did before comparisons took text. */
function comparisonOperandValue(operand: string): CellValue | null {
  const booleanWord = BOOLEAN_OPERAND.exec(operand)?.[1];
  if (booleanWord !== undefined) return booleanWord.toLowerCase() === "true";
  const joined = evaluateConcat(operand);
  if (joined !== null) return joined;
  // A literal may come wrapped, `("a")` or a text cell as `(A1)`; brackets that wrap all of it change nothing.
  if (isSafeArithmetic(operand) || isLoneLiteral(stripOuterParens(operand))) return evalValidatedExpression(operand);
  return null;
}

export { answeredAtRoot, comparisonOperandValue, evalValidatedExpression, evaluateConcat };
