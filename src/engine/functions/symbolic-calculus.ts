/**
 * DERIV.TEXT, INTEG.TEXT and TAYLOR: not Excel or Google Sheets functions. DERIV.TEXT writes the derivative of
 * a LAMBDA's body as formula text and INTEG.TEXT an antiderivative (#N/A where its rules do not apply); TAYLOR
 * spills the Taylor coefficients f⁽ᵏ⁾(x0)/k! by Taylor-mode automatic differentiation over the same expression.
 * A body using anything outside the supported functions is #VALUE!, so no answer is ever silently wrong.
 */

import { hasInvalidParameter, parseLambda } from "../nameBinding";
import { stripOuterParens } from "../outerParens";
import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, NAME_ERROR, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import { isCellArray } from "../cellArray";
import { shapedValueOf } from "./let-lambda";
import { derivative, type TanhSpelling } from "./symbolic-derivative";
import { ExactWriter } from "./symbolic-exact-writer";
import { shadowsCall } from "./symbolic-call-shadow";
import { ExprStore, treeSize, type Expr } from "./symbolic-expression";
import { antiderivative } from "./symbolic-integral";
import { parseBody } from "./symbolic-parse";
import { expressionText } from "./symbolic-print";
import { Algebra } from "./symbolic-simplify";
import { isLeftOut, numberArg, optionalNumberArg, type Read } from "./table-args";
import { taylorCoefficients } from "./taylor-mode";

// Excel's longest cell text; a derivative written longer is #NUM!, as is one past the node budget on the way.
const MAX_TEXT_LENGTH = 32_767;
// Excel's longest formula: SECH text past it gives way to main's COSH text where that fits.
const MAX_FORMULA_LENGTH = 8192;
const MAX_NODES = 20_000;
// Each derivative deepens the tree a little; past this the recursive walks could run out of stack.
const MAX_DEPTH = 1_000;
const MAX_TEXT_ORDER = 10;
const MAX_TAYLOR_ORDER = 50;

interface Parsed {
  parameters: string[];
  body: Expr;
  store: ExprStore;
}

/** The LAMBDA argument's body as an expression: #NAME? for a LAMBDA whose parameter is no valid name, as its call is,
 *  and #VALUE! for anything else that is no LAMBDA of supported parts. */
function parsedLambda(args: string[], context: FunctionContext): Read<Parsed> {
  const written = stripOuterParens(requiredArg(context, args, 0));
  if (hasInvalidParameter(written)) return NAME_ERROR;
  const lambda = parseLambda(written);
  if (lambda === null || lambda.params.length === 0) return VALUE_ERROR;
  const parameters = lambda.params.map(({ name }) => name);
  const store = new ExprStore();
  const body = parseBody(lambda.body, parameters, store);
  return body === null ? VALUE_ERROR : { parameters, body, store };
}

/** A whole order from 1 to `most`, Excel-truncated; outside that #NUM!. */
function orderArg(args: string[], context: FunctionContext, index: number, most: number, fallback?: number): Read<number> {
  const order = fallback === undefined ? numberArg(args, context, index) : optionalNumberArg(args, context, index, fallback);
  if (isSpreadsheetErrorValue(order)) return order;
  const whole = Math.trunc(order);
  return whole >= 1 && whole <= most ? whole : NUM_ERROR;
}

/** The parameter to differentiate by, named as text (case aside); the first when left out. */
function parameterArg(args: string[], context: FunctionContext, parameters: string[]): Read<string> {
  if (isLeftOut(args, 1)) return parameters[0] ?? VALUE_ERROR;
  const written = context.evaluateFormula(requiredArg(context, args, 1));
  if (isSpreadsheetErrorValue(written)) return written;
  const named = typeof written === "string" ? parameters.find((name) => name.toUpperCase() === written.trim().toUpperCase()) : undefined;
  return named ?? VALUE_ERROR;
}

/** The LAMBDA and the parameter it is read by, as DERIV.TEXT and INTEG.TEXT take them. */
function lambdaByParameter(args: string[], context: FunctionContext): Read<{ parsed: Parsed; parameter: string }> {
  const parsed = parsedLambda(args, context);
  if (isSpreadsheetErrorValue(parsed)) return parsed;
  const parameter = parameterArg(args, context, parsed.parameters);
  return isSpreadsheetErrorValue(parameter) ? parameter : { parsed, parameter };
}

const withinBudget = (node: Expr): Read<Expr> => (node.depth > MAX_DEPTH || treeSize(node, MAX_NODES) > MAX_NODES ? NUM_ERROR : node);

/** The `order`th derivative, TANH's written as `spelling` says, or #NUM! once it outgrows the node budget. */
function repeatedDerivative(parsed: Parsed, parameter: string, order: number, spelling: TanhSpelling): Read<Expr> {
  const algebra = new Algebra(parsed.store);
  const parameters = new Set(parsed.parameters.map((name) => name.toUpperCase()));
  return Array.from({ length: order }).reduce<Read<Expr>>(
    (current) => (isSpreadsheetErrorValue(current) ? current : withinBudget(derivative(algebra, current, parameter, parameters, spelling))),
    parsed.body,
  );
}

/** The expression as formula text, #NUM! past Excel's longest cell text. */
function boundedText(node: Read<Expr>): Read<string> {
  if (isSpreadsheetErrorValue(node)) return node;
  const text = expressionText(node);
  return text.length > MAX_TEXT_LENGTH ? NUM_ERROR : text;
}

/** The derivative's formula text in one spelling: #NUM! past its budgets, #N/A where a parameter captures a call. */
function spelledDerivative(parsed: Parsed, parameter: string, order: number, spelling: TanhSpelling): Read<string> {
  const node = repeatedDerivative(parsed, parameter, order, spelling);
  const text = boundedText(node);
  if (isSpreadsheetErrorValue(node) || isSpreadsheetErrorValue(text)) return text;
  return shadowsCall(parsed.parameters, [node]) ? NA_ERROR : text;
}

/** The derivative as formula text, among spellings no parameter captures: TANH's through SECH where that fits Excel's longest
 *  formula; else through COSH, where that fits; else the first within the longest cell text. #N/A where only captured ones fit. */
function derivativeText(parsed: Parsed, parameter: string, order: number): Read<string> {
  if (shadowsCall(parsed.parameters, [parsed.body])) return NA_ERROR;
  const throughSech = spelledDerivative(parsed, parameter, order, "sech");
  if (typeof throughSech === "string" && throughSech.length <= MAX_FORMULA_LENGTH) return throughSech;
  const spellings = [throughSech, spelledDerivative(parsed, parameter, order, "cosh")];
  const fitting = (limit: number): string | undefined => spellings.find((text): text is string => typeof text === "string" && text.length <= limit);
  return fitting(MAX_FORMULA_LENGTH) ?? fitting(MAX_TEXT_LENGTH) ?? (spellings.includes(NA_ERROR) ? NA_ERROR : NUM_ERROR);
}

// DERIV.TEXT(lambda, [parameter], [order]): the derivative as formula text over the LAMBDA's parameters.
const derivTextHandler: FunctionHandler = (args, context) => {
  const read = lambdaByParameter(args, context);
  if (isSpreadsheetErrorValue(read)) return read;
  const { parsed, parameter } = read;
  const order = orderArg(args, context, 2, MAX_TEXT_ORDER, 1);
  if (isSpreadsheetErrorValue(order)) return order;
  return derivativeText(parsed, parameter, order);
};

// A name given twice leaves the engine binding it to the later argument, so which one to integrate by is unclear;
// a parameter named like a function called in the body or the answer would shadow that call, so that is #N/A.
const hasRepeatedParameter = (parameters: string[]): boolean => new Set(parameters.map((name) => name.toUpperCase())).size !== parameters.length;

// INTEG.TEXT(lambda, [parameter]): an antiderivative as formula text, #N/A where no rule applies.
const integTextHandler: FunctionHandler = (args, context) => {
  const read = lambdaByParameter(args, context);
  if (isSpreadsheetErrorValue(read)) return read;
  const { parsed, parameter } = read;
  if (hasRepeatedParameter(parsed.parameters)) return VALUE_ERROR;
  if (isSpreadsheetErrorValue(withinBudget(parsed.body))) return NUM_ERROR;
  const result = antiderivative(new ExactWriter(parsed.store), parsed.body, parameter);
  const inBudget = result === null ? NA_ERROR : withinBudget(result);
  if (isSpreadsheetErrorValue(inBudget)) return inBudget;
  return shadowsCall(parsed.parameters, [parsed.body, inBudget]) ? NA_ERROR : boundedText(inBudget);
};

/** A constant leaf's number: a reference's or a name's value, TRUE and FALSE as 1 and 0, a blank as 0. */
function constantReader(context: FunctionContext): (text: string) => number | null {
  return (text) => {
    const value = shapedValueOf(text, context);
    if (isCellArray(value)) return null;
    if (typeof value === "number") return value;
    if (typeof value === "boolean") return value ? 1 : 0;
    return value === null || value === "" ? 0 : null;
  };
}

// TAYLOR(lambda, x0, order): a column of f⁽ᵏ⁾(x0)/k! for k = 0 … order.
const taylorHandler: FunctionHandler = (args, context) => {
  const parsed = parsedLambda(args, context);
  if (isSpreadsheetErrorValue(parsed)) return parsed;
  const [variable] = parsed.parameters;
  if (variable === undefined || parsed.parameters.length !== 1) return VALUE_ERROR;
  const x0 = numberArg(args, context, 1);
  if (isSpreadsheetErrorValue(x0)) return x0;
  const order = orderArg(args, context, 2, MAX_TAYLOR_ORDER);
  if (isSpreadsheetErrorValue(order)) return order;
  const coefficients = taylorCoefficients(parsed.body, { variable, x0, order, constantValue: constantReader(context) });
  // Adding 0 turns a -0 (from a negated zero coefficient) into the 0 a cell shows.
  return isSpreadsheetErrorValue(coefficients) ? coefficients : coefficients.map((coefficient) => [coefficient + 0]);
};

functionRegistry.register({
  name: "DERIV.TEXT",
  handler: derivTextHandler,
  minArgs: 1,
  maxArgs: 3,
  category: "Mathematical",
  description:
    "Writes the derivative of a LAMBDA's body as formula text over its parameters, by parameter (the first when left out) to order 1-10: operators, POWER, EXP, LN, LOG, SQRT, the trigonometric and hyperbolic functions and their inverses, ABS, SIGN and IF; correct but not fully simplified; references and names are constants; #VALUE! for anything else (not an Excel function)",
  examples: ["DERIV.TEXT(LAMBDA(x, x^2))", 'DERIV.TEXT(LAMBDA(x, y, x*SIN(y)), "y", 2)'],
});

functionRegistry.register({
  name: "INTEG.TEXT",
  handler: integTextHandler,
  minArgs: 1,
  maxArgs: 2,
  category: "Mathematical",
  description:
    "Writes an antiderivative of a LAMBDA's body as formula text, by parameter (the first when left out), without the constant of integration: polynomials, linearity, powers of a linear term (x^-1 as LN(ABS(x))), c^x, EXP, SIN, COS, SINH, COSH and SQRT of a linear term, a polynomial times EXP, SIN, COS, SINH or COSH by parts, a polynomial times SQRT or a non-whole power of a linear term by substitution, LN, LOG, LOG10, ATAN, ATANH, ASIN, ACOS, ASINH and ACOSH of a linear term alone or times a polynomial by parts, EXP, SINH or COSH times SIN or COS of linear terms and whole powers and products of SIN and COS, or of SINH and COSH, of linear terms, each alone or times a polynomial, TAN, COT, SEC, CSC and TANH of linear terms, the squares of TAN, SEC, CSC, COT and TANH and their whole powers from 3 by reduction, a polynomial of degree 0 or 1 times SEC^2, CSC^2, SEC*TAN or CSC*COT by parts, f(g) times a constant times g' by substitution for a polynomial g (EXP, SIN, COS, SINH, COSH, TAN and its kin, SQRT, powers and c^g, and g' over SQRT(g) or a power of g), a polynomial times or over SQRT of a quadratic, and ratios of polynomials through partial fractions, a polynomial over a binomial a*x^n + b (n from 3 to 30) through its roots; #N/A where those rules do not apply, #VALUE! for a body DERIV.TEXT cannot read (not an Excel function)",
  examples: ["INTEG.TEXT(LAMBDA(x, x*EXP(2*x)))", "INTEG.TEXT(LAMBDA(x, 1/(x^2+1)))", 'INTEG.TEXT(LAMBDA(x, y, y*x^2), "x")'],
});

functionRegistry.register({
  name: "TAYLOR",
  handler: taylorHandler,
  minArgs: 3,
  maxArgs: 3,
  category: "Mathematical",
  spills: true,
  description:
    "Spills the Taylor coefficients f(k)(x0)/k! for k = 0 to order (1-50) of a one-parameter LAMBDA at x0, by Taylor-mode automatic differentiation over the functions DERIV.TEXT supports, each coefficient carrying the rounding of its inputs and of the terms it sums; #NUM! where it finds the function not analytic at x0 (not an Excel function)",
  examples: ["TAYLOR(LAMBDA(x, EXP(x)), 0, 5)", "TAYLOR(LAMBDA(x, SIN(x)/(1+x)), 0.5, 4)"],
});
