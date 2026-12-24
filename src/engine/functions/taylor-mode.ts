/**
 * TAYLOR's walk: an expression evaluated on truncated Taylor series at x0 instead of numbers, memoised per
 * node, so f⁽ᵏ⁾(x0)/k! comes out with no algebra, carrying the rounding of its inputs and of the terms it sums. A constant leaf (a reference or a name)
 * is read through `constantValue`; one that is no number is #VALUE!. An IF or a comparison whose two sides
 * meet at x0 is #NUM! unless both are constant near x0: a truncated series cannot tell a side that only
 * touches the other from one equal to it throughout. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { childrenOf, mentionsOf, type ArithmeticOperator, type ComparisonOperator, type Expr } from "./symbolic-expression";
import {
  addSeries,
  constantSeries,
  divideSeries,
  multiplySeries,
  negateSeries,
  subtractSeries,
  underflowedExpSeries,
  variableSeries,
  type Series,
} from "./taylor-series-math";
import { isExactPolynomial } from "./taylor-exact-polynomial";
import { isSeries, power, RECOVERED_AS_ANSWER, SERIES_RULES, type Outcome } from "./taylor-rules";
import { recoveredVariablePower } from "./taylor-variable-power-math";
import { boundedWholePower, exactSeries, isIntact, negatedSeries, rangeKeptOperation, type BoundedSeries } from "./taylor-rational-bounds";
import { exact } from "./rangeKeptRecurrence";

interface TaylorPoint {
  variable: string;
  x0: number;
  order: number;
  constantValue: (text: string) => number | null;
}

const COMPARE: Readonly<Record<ComparisonOperator, (a: number, b: number) => boolean>> = {
  "=": (a, b) => a === b,
  "<>": (a, b) => a !== b,
  "<": (a, b) => a < b,
  ">": (a, b) => a > b,
  "<=": (a, b) => a <= b,
  ">=": (a, b) => a >= b,
};

/** The coefficients f⁽ᵏ⁾(x0)/k! for k = 0 … order, or the error. */
export function taylorCoefficients(root: Expr, point: TaylorPoint): Series | SpreadsheetError {
  const memo = new Map<number, Outcome>();
  const length = point.order + 1;
  const steady = steadyNear(point.variable);
  const evaluate = (node: Expr): Outcome => {
    const known = memo.get(node.id);
    if (known) return known;
    const plain = finite(seriesOf(node, { point, length, evaluate, steady, settled }));
    const outcome = isSeries(plain) ? rangeKept(node, plain) : plain;
    memo.set(node.id, outcome);
    return outcome;
  };
  const settled = settledNear(steady, evaluate);
  const rangeKept = rangeGuard(evaluate, steady);
  const answer = evaluate(root);
  const underflowed = recoveredUnderflow(root, point, evaluate);
  if (underflowed !== null) return underflowed;
  if (!isSpreadsheetErrorValue(answer)) return answer;
  return recoveredAnswer(root, point, evaluate) ?? recoveredPower(root, point, evaluate) ?? answer;
}

/** The root EXP's series on the scaled route where its start e^{a_0} is below the normal doubles
 *  (underflowedExpSeries), under recoveredAnswer's gate; null otherwise. Tried whatever the plain answer, which there is
 *  a finite series of wrong zeros; only the root, since a later step would lift a coefficient's lost digits. A variable
 *  power is left out: its EXP reads LN f and a product, which are rounded, as exact. */
function recoveredUnderflow(root: Expr, point: TaylorPoint, evaluate: (node: Expr) => Outcome): Series | null {
  if (root.kind !== "call" || root.name !== "EXP" || !permitsRecovery(root.name, root.args, point)) return null;
  const args = allSeries(root.args, evaluate);
  const series = isSpreadsheetErrorValue(args) || args[0] === undefined ? null : underflowedExpSeries(args[0]);
  return series !== null && series.every(Number.isFinite) ? series : null;
}

/** The root power's series by the factored route, where the root is base^exponent or POWER(base, exponent) of two exact
 *  polynomials expanded at 0, for the same reason as recoveredAnswer's gate; null otherwise. */
function recoveredPower(root: Expr, point: TaylorPoint, evaluate: (node: Expr) => Outcome): Series | null {
  const operands = powerOperands(root, point);
  if (operands === null || point.x0 !== 0 || !operands.every((operand) => isExactPolynomial(operand, point.variable))) return null;
  const args = allSeries(operands, evaluate);
  return isSpreadsheetErrorValue(args) ? null : recoveredVariablePower(args[0] ?? [], args[1] ?? []);
}

/** A power's base and exponent, or null for any other node; a parameter spelled POWER shadows the function. */
function powerOperands(root: Expr, point: TaylorPoint): Expr[] | null {
  if (root.kind === "arithmetic" && root.operator === "^") return [root.left, root.right];
  const isPowerCall = root.kind === "call" && root.name === "POWER" && root.args.length === 2 && point.variable.toUpperCase() !== "POWER";
  return isPowerCall ? root.args : null;
}

/** The root call's series with its lost coefficients recovered, where the root is one of RECOVERED_AS_ANSWER's
 *  functions of an exact polynomial expanded at 0, and its plain series has a coefficient that is no finite number;
 *  null otherwise. The recovery takes its argument's coefficients as exact, which only such an argument guarantees:
 *  one formed by a rounded operation can have lost a coefficient to cancellation or underflow. Only the root: a series
 *  any other node reads keeps the plain recurrence's coefficients. */
function recoveredAnswer(root: Expr, point: TaylorPoint, evaluate: (node: Expr) => Outcome): Series | null {
  const rule = root.kind === "call" ? RECOVERED_AS_ANSWER[root.name] : undefined;
  if (root.kind !== "call" || rule === undefined || !permitsRecovery(root.name, root.args, point)) return null;
  const length = point.order + 1;
  const args = allSeries(root.args, evaluate);
  if (isSpreadsheetErrorValue(args)) return null;
  const plain = calledSeries(root.name, args, length);
  if (isSeries(plain) && plain.every(Number.isFinite)) return null;
  const recovered = rule(args, { length });
  return isSeries(recovered) && recovered.every(Number.isFinite) ? recovered : null;
}

interface Walk {
  point: TaylorPoint;
  length: number;
  evaluate: (node: Expr) => Outcome;
  /** Whether a node is exactly constant near x0, not merely to the order kept. */
  steady: (node: Expr) => boolean;
  /** steady, or constant near x0 by what the walk evaluated; read only by a power. */
  settled: (node: Expr) => boolean;
}

/** Free of the variable, a comparison (one that reached a value is constant near x0), or built only of those. */
function steadyNear(variable: string): (node: Expr) => boolean {
  const mentions = mentionsOf(variable);
  const seen = new Map<number, boolean>();
  const visit = (node: Expr): boolean => {
    const known = seen.get(node.id);
    if (known !== undefined) return known;
    const steady = !mentions(node) || node.kind === "comparison" || (node.kind !== "variable" && childrenOf(node).every(visit));
    seen.set(node.id, steady);
    return steady;
  };
  return visit;
}

/** Steady, an IF by the arm it picks near x0, a SIGN (it answers only at a nonzero start), or built only of those: each
 *  constant near x0 once evaluated, whatever the variable does in an arm not picked. An unpicked arm is never visited. */
function settledNear(steady: (node: Expr) => boolean, evaluate: (node: Expr) => Outcome): (node: Expr) => boolean {
  const seen = new Map<number, boolean>();
  const visit = (node: Expr): boolean => {
    const known = seen.get(node.id);
    if (known !== undefined) return known;
    const settled = steady(node) || settledByKind(node, visit, steady, evaluate);
    seen.set(node.id, settled);
    return settled;
  };
  return visit;
}

function settledByKind(node: Expr, visit: (node: Expr) => boolean, steady: (node: Expr) => boolean, evaluate: (node: Expr) => Outcome): boolean {
  if (node.kind === "variable") return false;
  if (node.kind !== "call") return childrenOf(node).every(visit);
  if (node.name === "SIGN") return true;
  if (node.name !== "IF") return node.args.every(visit);
  const arm = pickedArm(node.args, evaluate, steady);
  return arm === LEFT_OUT || (arm !== null && visit(arm));
}

const LEFT_OUT = "left out";

/** The IF arm its condition picks near x0, LEFT_OUT for an arm not written (0), or null where it picks none. */
function pickedArm(
  [condition, whenTrue, whenFalse]: Expr[],
  evaluate: (node: Expr) => Outcome,
  steady: (node: Expr) => boolean,
): Expr | typeof LEFT_OUT | null {
  const test = condition === undefined || whenTrue === undefined ? null : evaluate(condition);
  if (test === null || !isSeries(test)) return null;
  if (test[0] !== 0) return whenTrue ?? null;
  if (condition === undefined || !steady(condition)) return null;
  return whenFalse ?? LEFT_OUT;
}

// Past this a whole power's bounds would be worked by too many products to be worth it; it keeps its plain bounds.
const MOST_BOUNDED_POWER = 64;

interface RangeMemory {
  boundedOf: (node: Expr) => BoundedSeries;
  trustOf: (node: Expr) => readonly boolean[];
  bounds: Map<number, BoundedSeries>;
  trust: Map<number, readonly boolean[]>;
}

/** Each node's bounded series and which coefficients may be taken as the plain route takes them: an operation's own
 *  where rangeGuard recorded them, a negation's, a whole power's and an IF's picked arm's from their operands, and any
 *  other node's plain coefficients taken as exact, as the plain recurrences take them. */
function rangeMemory(evaluate: (node: Expr) => Outcome, steady: (node: Expr) => boolean): RangeMemory {
  const bounds = new Map<number, BoundedSeries>();
  const trust = new Map<number, readonly boolean[]>();
  const boundedOf = (node: Expr): BoundedSeries => {
    const plain = evaluate(node);
    const own = bounds.get(node.id) ?? (isSeries(plain) ? (ownBounds(node, boundedOf, evaluate, steady) ?? exactSeries(plain)) : []);
    bounds.set(node.id, own);
    return own;
  };
  const trustOf = (node: Expr): readonly boolean[] => {
    const plain = evaluate(node);
    const known = trust.get(node.id) ?? inheritedTrust(node, trustOf, evaluate, steady);
    if (known !== null) return known;
    const own = boundedOf(node);
    return isSeries(plain) ? plain.map((value, k) => isIntact(value, own[k] ?? exact(0))) : [];
  };
  return { boundedOf, trustOf, bounds, trust };
}

/** Each node's answer with +, −, · and / kept from underflow (rangeKeptOperation), its bounds recorded for consumers. */
function rangeGuard(evaluate: (node: Expr) => Outcome, steady: (node: Expr) => boolean): (node: Expr, plain: Series) => Outcome {
  const { boundedOf, trustOf, bounds, trust } = rangeMemory(evaluate, steady);
  return (node, plain) => {
    if (node.kind !== "arithmetic" || node.operator === "^") return plain;
    const operands = [node.left, node.right];
    const kept = rangeKeptOperation(node.operator, plain, operands.map(trustOf), operands.map(boundedOf));
    bounds.set(node.id, kept.bounds);
    trust.set(node.id, kept.trusted);
    return kept.answer ?? NUM_ERROR;
  };
}

/** A negation's or an IF's trust, its operand's or its picked arm's; null for any other node. */
function inheritedTrust(
  node: Expr,
  trustOf: (node: Expr) => readonly boolean[],
  evaluate: (node: Expr) => Outcome,
  steady: (node: Expr) => boolean,
): readonly boolean[] | null {
  if (node.kind === "negate") return trustOf(node.operand);
  if (node.kind !== "call" || node.name !== "IF") return null;
  const arm = pickedArm(node.args, evaluate, steady);
  return arm === null || arm === LEFT_OUT ? null : trustOf(arm);
}

/** A node's own bounded series where it has one other than its plain coefficients: a negation, an IF's picked arm, or a
 *  whole power of a steady exponent; null otherwise. */
function ownBounds(
  node: Expr,
  boundedOf: (node: Expr) => BoundedSeries,
  evaluate: (node: Expr) => Outcome,
  steady: (node: Expr) => boolean,
): BoundedSeries | null {
  if (node.kind === "negate") return negatedSeries(boundedOf(node.operand));
  if (node.kind === "call" && node.name === "IF") {
    const arm = pickedArm(node.args, evaluate, steady);
    return arm === null || arm === LEFT_OUT ? null : boundedOf(arm);
  }
  const operands = powerOperandsOf(node);
  const exponent = operands === null || !steady(operands[1]) ? null : evaluate(operands[1]);
  const whole = exponent !== null && isSeries(exponent) ? (exponent[0] ?? Number.NaN) : Number.NaN;
  const isWhole = Number.isInteger(whole) && whole >= 0 && whole <= MOST_BOUNDED_POWER;
  return operands !== null && isWhole ? boundedWholePower(boundedOf(operands[0]), whole) : null;
}

/** A power's base and exponent, written either way, or null. */
function powerOperandsOf(node: Expr): [Expr, Expr] | null {
  if (node.kind === "arithmetic" && node.operator === "^") return [node.left, node.right];
  const [base, exponent] = node.kind === "call" && node.name === "POWER" ? node.args : [];
  return base === undefined || exponent === undefined ? null : [base, exponent];
}

/** A series with a coefficient that is no finite number is #NUM!. */
const finite = (outcome: Outcome): Outcome => (isSeries(outcome) && !outcome.every(Number.isFinite) ? NUM_ERROR : outcome);

/** Whether a call's one argument is an exact polynomial and the series is expanded at 0, where shifting it is exact. */
// A parameter spelled as the root's function shadows it when the LAMBDA is called, so the call is no sine or cosine.
const permitsRecovery = (name: string, args: readonly Expr[], point: TaylorPoint): boolean =>
  name !== point.variable.toUpperCase() && point.x0 === 0 && args.length === 1 && args[0] !== undefined && isExactPolynomial(args[0], point.variable);

/** The children's series, or the first error among them. */
function allSeries(nodes: Expr[], evaluate: (node: Expr) => Outcome): Series[] | SpreadsheetError {
  const outcomes = nodes.map(evaluate);
  return outcomes.find(isSpreadsheetErrorValue) ?? outcomes.filter(isSeries);
}

function seriesOf(node: Expr, walk: Walk): Outcome {
  const { point, length, evaluate } = walk;
  switch (node.kind) {
    case "number":
      return constantSeries(node.value, length);
    case "variable":
      return node.name.toUpperCase() === point.variable.toUpperCase() ? variableSeries(point.x0, length) : VALUE_ERROR;
    case "constant":
      return leafSeries(point.constantValue(node.text), length);
    case "negate":
      return withSeries([node.operand], evaluate, ([a]) => negateSeries(a ?? []));
    case "arithmetic": {
      const operator = node.operator;
      if (operator === "^") return poweredSeries([node.left, node.right], walk);
      return withSeries([node.left, node.right], evaluate, ([a, b]) => arithmetic(operator, a ?? [], b ?? []));
    }
    case "comparison":
      return withSeries([node.left, node.right], evaluate, ([a, b]) =>
        comparison(node.operator, a ?? [], b ?? [], walk.steady(node.left) && walk.steady(node.right)),
      );
    case "call":
      return calledNode(node.name, node.args, walk);
  }
}

function calledNode(name: string, args: Expr[], walk: Walk): Outcome {
  if (name === "IF") return chosenBranch(args, walk);
  if (name === "POWER") return poweredSeries(args, walk);
  return withSeries(args, walk.evaluate, (series) => calledSeries(name, series, walk.length));
}

/** base^exponent or POWER(base, exponent), with whether each side is constant near x0, which the power rule reads. */
function poweredSeries(operands: Expr[], { evaluate, settled }: Walk): Outcome {
  const [base, exponent] = operands;
  if (base === undefined || exponent === undefined) return VALUE_ERROR;
  return withSeries([base, exponent], evaluate, ([a, b]) => power(a ?? [], b ?? [], { base: settled(base), exponent: settled(exponent) }));
}

const leafSeries = (value: number | null, length: number): Outcome => (value === null ? VALUE_ERROR : constantSeries(value, length));

function withSeries(nodes: Expr[], evaluate: (node: Expr) => Outcome, combine: (series: Series[]) => Outcome): Outcome {
  const series = allSeries(nodes, evaluate);
  return isSpreadsheetErrorValue(series) ? series : combine(series);
}

function arithmetic(operator: Exclude<ArithmeticOperator, "^">, a: Series, b: Series): Outcome {
  switch (operator) {
    case "+":
      return addSeries(a, b);
    case "-":
      return subtractSeries(a, b);
    case "*":
      return multiplySeries(a, b);
    case "/":
      return divideSeries(a, b) ?? NUM_ERROR;
  }
}

/** A comparison is 1 or 0 near x0, or #NUM! where its sides meet at x0 and are not both constant there. */
function comparison(operator: ComparisonOperator, a: Series, b: Series, sidesSteady: boolean): Outcome {
  if (a[0] === b[0] && !sidesSteady) return NUM_ERROR;
  return constantSeries(COMPARE[operator](a[0] ?? 0, b[0] ?? 0) ? 1 : 0, a.length);
}

/** The IF branch its condition picks near x0; a condition at 0 there that is not constant near x0 is #NUM!. */
function chosenBranch(args: Expr[], { evaluate, length, steady }: Walk): Outcome {
  const [condition, whenTrue] = args;
  if (condition === undefined || whenTrue === undefined) return VALUE_ERROR;
  const test = evaluate(condition);
  if (!isSeries(test)) return test;
  const arm = pickedArm(args, evaluate, steady);
  if (arm === null) return NUM_ERROR;
  return arm === LEFT_OUT ? constantSeries(0, length) : evaluate(arm);
}

function calledSeries(name: string, args: Series[], length: number): Outcome {
  const rule = SERIES_RULES[name];
  return rule === undefined ? VALUE_ERROR : rule(args, { length });
}
