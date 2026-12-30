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
import { correctedVariablePower, recoveredVariablePower, underflowedVariablePower } from "./taylor-variable-power-math";
import { functionView, ROUTE_GENERATIONS, viewRuleName } from "./taylor-function-bounds";
import { nestedCallKept, nestedRouteName, reachedRouteName, readsLostArgument, vetoesOnlyAtNestedCalls } from "./taylor-nested-bounds";
import { negatedSeries, plainView, rangeKeptOperation, rangeKeptPower, type RangeKept, type SeriesView } from "./taylor-rational-bounds";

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
  const { evaluate, isRefused } = guardedEvaluator(point);
  const evaluated = evaluate(root);
  const answer = isSeries(evaluated) && isRefused(root) ? NUM_ERROR : evaluated;
  const underflowed = recoveredUnderflow(root, point, evaluate) ?? exactPowerOf(root, point, evaluate, underflowedVariablePower);
  if (underflowed !== null) return underflowed;
  if (isSeries(answer)) return exactPowerOf(root, point, evaluate, (base, exponent) => correctedVariablePower(base, exponent, answer)) ?? answer;
  return recoveredAnswer(root, point, evaluate) ?? exactPowerOf(root, point, evaluate, recoveredVariablePower) ?? answer;
}

/** Every node's series through the guard, once: #NUM! where it reads a refused child as a plain double. */
function guardedEvaluator(point: TaylorPoint): { evaluate: (node: Expr) => Outcome; isRefused: Predicate } {
  const memo = new Map<number, Outcome>();
  const [length, steady] = [point.order + 1, steadyNear(point.variable)];
  const evaluate = (node: Expr): Outcome => {
    const known = memo.get(node.id);
    if (known) return known;
    const outcome = readsRefused(node) ? NUM_ERROR : guarded(node, finite(seriesOf(node, { point, length, evaluate, steady, settled })));
    memo.set(node.id, outcome);
    return outcome;
  };
  const guarded = (node: Expr, plain: Outcome): Outcome => (isSeries(plain) ? guard.kept(node, plain) : plain);
  // Checked before the node reads them, so nothing (an IF's arm included) is worked from a refused value.
  const readsRefused = (node: Expr): boolean => readsRefusedChild(node, evaluate, settled, guard.isStrictlyRefused);
  const settled = settledNear(steady, evaluate);
  const guard = rangeGuard(evaluate, steady, settled);
  const inGrammar = rationalGrammar();
  // Only in a formula built wholly from nodes that see their losses are the narrowed checks read; any other node may
  // hide a loss in a function, an exponent or a picked arm, so such a formula keeps #618's refusals.
  return { evaluate, isRefused: (node) => (inGrammar(node) ? guard.isRefused(node) : guard.isStrictlyRefused(node)) };
}

/** The root EXP's series on the scaled route where its start e^{a_0} is below the normal doubles
 *  (underflowedExpSeries), under recoveredAnswer's gate; null otherwise. Tried whatever the plain answer, which there is
 *  a finite series of wrong zeros; only the root, since a later step would lift a coefficient's lost digits. A variable
 *  power takes the factored route instead (underflowedVariablePower), which bounds LN f and the product it reads. */
function recoveredUnderflow(root: Expr, point: TaylorPoint, evaluate: (node: Expr) => Outcome): Series | null {
  if (root.kind !== "call" || root.name !== "EXP" || !permitsRecovery(root.name, root.args, point)) return null;
  const args = allSeries(root.args, evaluate);
  const series = isSpreadsheetErrorValue(args) || args[0] === undefined ? null : underflowedExpSeries(args[0]);
  return series !== null && series.every(Number.isFinite) ? series : null;
}

/** The root power's series by a factored route (`route`), where the root is base^exponent or POWER(base, exponent) of two
 *  exact polynomials expanded at 0, for the same reason as recoveredAnswer's gate; null otherwise. */
function exactPowerOf(
  root: Expr,
  point: TaylorPoint,
  evaluate: (node: Expr) => Outcome,
  route: (base: Series, exponent: Series) => Series | null,
): Series | null {
  const operands = powerOperands(root, point);
  if (operands === null || point.x0 !== 0 || !operands.every((operand) => isExactPolynomial(operand, point.variable))) return null;
  const args = allSeries(operands, evaluate);
  return isSpreadsheetErrorValue(args) ? null : route(args[0] ?? [], args[1] ?? []);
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

// Past this a whole power's bounds would be worked by too many products to be worth it; it stands as its plain series.
const MOST_BOUNDED_POWER = 64;

type Predicate = (node: Expr) => boolean;

/** +, −, ·, / and whole powers kept from underflow (taylor-rational-bounds.ts): every node keeps its plain coefficients,
 *  and one whose bound cannot keep them is refused. Consumers read an operation's or power's own view, a negation's and
 *  an IF's picked arm's from their operand, and any other node's plain coefficients, trusted and taken as exact. Each
 *  later reading takes a function call's view from the bounded routes of one generation (functionView); a node any
 *  reading refuses is refused, so a function's bound only adds refusals, never answers one another reading refused; a
 *  reading that vetoesOnlyAtNestedCalls refuses only at its nested calls. A strict reader of a
 *  node (anything but a rational consumer) sees #618's refusals (strictAnswer); the formula's answer sees the node's own. */
function rangeGuard(evaluate: (node: Expr) => Outcome, steady: Predicate, settled: Predicate): Guard {
  const readings = [[], ...ROUTE_GENERATIONS].map((routes) => viewReading(evaluate, steady, routes));
  const [refused, strictlyRefused] = [new Set<number>(), new Set<number>()];
  const kept = (node: Expr, plain: Series): Outcome => {
    const ranges = readings.map(({ views, viewOf, routes }, index) => {
      const range = keptOf(node, plain, { viewOf, routes, evaluate, settled, routedViewOf: readings[index - 1]?.viewOf ?? viewOf });
      if (range !== null) views.set(node.id, range.view);
      return vetoesOnlyAtNestedCalls(routes) && !isNestedCall(node) ? null : range;
    });
    if (ranges.some((range) => range?.answer === null)) refused.add(node.id);
    if (ranges.some((range) => range?.strictAnswer === null)) strictlyRefused.add(node.id);
    return plain;
  };
  const refusedIn =
    (set: Set<number>): Predicate =>
    (node) =>
      set.has(node.id) || derivedFrom(node, evaluate, steady).some(refusedIn(set));
  return { kept, isRefused: refusedIn(refused), isStrictlyRefused: refusedIn(strictlyRefused) };
}

/** A call keptOf reads through nestedKeptOf: a call that is no power. */
const isNestedCall = (node: Expr): boolean => node.kind === "call" && powerOperandsOf(node) === null;

interface ViewReading {
  views: Map<number, SeriesView>;
  viewOf: (node: Expr) => SeriesView;
  routes: readonly string[];
}

/** Whether a node alone is one whose every loss the rational bounds see: an input double, a negation, +, −, ·, / or a
 *  power to a written whole number the bounded power takes. Any other node may lose a term its plain value and bound hide. */
function seesItsLosses(node: Expr): boolean {
  const exponent = powerOperandsOf(node)?.[1];
  if (exponent !== undefined)
    return exponent.kind === "number" && Number.isInteger(exponent.value) && exponent.value >= 0 && exponent.value <= MOST_BOUNDED_POWER;
  return node.kind === "number" || node.kind === "variable" || node.kind === "constant" || node.kind === "negate" || node.kind === "arithmetic";
}

/** Whether every node in a node's subtree sees its losses, worked once per node (#802). */
function rationalGrammar(): Predicate {
  const known = new Map<number, boolean>();
  const inGrammar = (node: Expr): boolean => {
    const result = known.get(node.id) ?? (seesItsLosses(node) && childrenOf(node).every(inGrammar));
    known.set(node.id, result);
    return result;
  };
  return inGrammar;
}

/** One reading of every node's view, its kept views stored in its own map; a call to one of `routes` takes its bounded view. */
function viewReading(evaluate: (node: Expr) => Outcome, steady: Predicate, routes: readonly string[]): ViewReading {
  const views = new Map<number, SeriesView>();
  const viewOf = (node: Expr): SeriesView => {
    const plain = evaluate(node);
    const series = isSeries(plain) ? plain : [];
    const called = (): SeriesView | null => calledView(node, series, evaluate, routes);
    return views.get(node.id) ?? derivedView(node, series, viewOf, evaluate, steady) ?? called() ?? plainView(series);
  };
  return { views, viewOf, routes };
}

interface Guard {
  kept: (node: Expr, plain: Series) => Outcome;
  isRefused: (node: Expr) => boolean;
  isStrictlyRefused: (node: Expr) => boolean;
}

/** The operand a negation's or an IF's view is derived from, as derivedView reads it; none for any other node. */
function derivedFrom(node: Expr, evaluate: (node: Expr) => Outcome, steady: Predicate): Expr[] {
  if (node.kind === "negate") return [node.operand];
  if (node.kind !== "call" || node.name !== "IF") return [];
  const arm = pickedArm(node.args, evaluate, steady);
  return arm === null || arm === LEFT_OUT ? [] : [arm];
}

/** Whether a node would read a refused child as a plain double, judged in the order the node reads its children: every
 *  child except an operation's operands, the base of a whole power from 1, a negation's operand and an IF's arms. */
function readsRefusedChild(node: Expr, evaluate: (node: Expr) => Outcome, settled: Predicate, isRefused: Predicate): boolean {
  const refused = (child: Expr): boolean => isSeries(evaluate(child)) && isRefused(child);
  const operands = powerOperandsOf(node);
  if (operands === null) return strictChildren(node).some(refused);
  const [base, exponent] = operands;
  evaluate(base);
  // An exponent that is an error leaves the power an error before anything settles it.
  if (!isSeries(evaluate(exponent))) return false;
  if (isRefused(exponent)) return true;
  // A 0th power reads its base only as a domain check, so the base is read as a plain value there.
  return (wholeExponent(exponent, evaluate, settled) ?? 0) > 0 ? false : refused(base);
}

/** A node's children read as plain doubles, for any node but a power. */
function strictChildren(node: Expr): Expr[] {
  if ((node.kind === "arithmetic" && node.operator !== "^") || node.kind === "negate") return [];
  return node.kind === "call" && node.name === "IF" ? node.args.slice(0, 1) : childrenOf(node);
}

interface KeptReading {
  viewOf: (node: Expr) => SeriesView;
  /** The reading before this one's view; a reading carrying only reached coefficients reads nested arguments through it. */
  routedViewOf: (node: Expr) => SeriesView;
  routes: readonly string[];
  evaluate: (node: Expr) => Outcome;
  settled: Predicate;
}

/** A rational operation's, whole power's or nested call's kept answer, or null for any other node. */
function keptOf(node: Expr, plain: Series, reading: KeptReading): RangeKept | null {
  const { viewOf, evaluate, settled } = reading;
  if (node.kind === "arithmetic" && node.operator !== "^") return rangeKeptOperation(node.operator, plain, [viewOf(node.left), viewOf(node.right)]);
  const operands = powerOperandsOf(node);
  if (operands === null) return nestedKeptOf(node, plain, reading);
  const whole = wholeExponent(operands[1], evaluate, settled);
  return whole === null ? null : rangeKeptPower(plain, viewOf(operands[0]), whole);
}

/** A call of one argument read on that argument's bounds where the reading routes it (nestedCallKept); null otherwise. */
function nestedKeptOf(node: Expr, plain: Series, { viewOf, routedViewOf, routes, evaluate }: KeptReading): RangeKept | null {
  const argument = node.kind === "call" && node.args.length === 1 ? node.args[0] : undefined;
  if (node.kind !== "call" || argument === undefined) return null;
  const reachedOnly = routes.includes(reachedRouteName(node.name));
  if (!reachedOnly && !routes.includes(nestedRouteName(node.name))) return null;
  // The argument is read as the reading before reads it, so narrowing what is carried never drops a check that one makes.
  const argumentView = reachedOnly ? routedViewOf(argument) : viewOf(argument);
  // Checked first, so a call with nothing lost does not work its own bounded view in this reading too.
  if (!readsLostArgument(argumentView)) return null;
  return nestedCallKept(node.name, plain, argumentView, calledView(node, plain, evaluate, routes) ?? plainView(plain), reachedOnly);
}

/** A constant exponent's whole value from 0 to MOST_BOUNDED_POWER, or null. */
function wholeExponent(exponent: Expr, evaluate: (node: Expr) => Outcome, settled: Predicate): number | null {
  const series = settled(exponent) ? evaluate(exponent) : null;
  const value = series !== null && isSeries(series) ? (series[0] ?? Number.NaN) : Number.NaN;
  return Number.isInteger(value) && value >= 0 && value <= MOST_BOUNDED_POWER ? value : null;
}

/** A negation's view from its operand's, an IF's from its picked arm's; null for any other node. */
function derivedView(node: Expr, plain: Series, viewOf: (node: Expr) => SeriesView, evaluate: (node: Expr) => Outcome, steady: Predicate): SeriesView | null {
  if (node.kind === "negate") {
    const operand = viewOf(node.operand);
    return { plain, trusted: operand.trusted, vouched: operand.vouched, bounds: () => negatedSeries(operand.bounds()) };
  }
  if (node.kind !== "call" || node.name !== "IF") return null;
  const arm = pickedArm(node.args, evaluate, steady);
  return arm === null || arm === LEFT_OUT ? null : { ...viewOf(arm), plain };
}

/** A call to one of `routes`' view from its rule's bounded route (functionView); null for any other node. */
function calledView(node: Expr, plain: Series, evaluate: (node: Expr) => Outcome, routes: readonly string[]): SeriesView | null {
  const called = routedCall(node);
  // Checked first, so an IF's left-out arm, or any call with no bounded route here, is never evaluated here.
  if (called === null || !routes.includes(called.name)) return null;
  const args = allSeries(called.args, evaluate);
  return isSpreadsheetErrorValue(args) ? null : functionView(viewRuleName(called.name, args, routes), args, plain);
}

/** A call's name and arguments, a power's written either way as POWER(base, exponent); null for any other node. */
function routedCall(node: Expr): { name: string; args: Expr[] } | null {
  const operands = powerOperandsOf(node);
  if (operands !== null) return { name: "POWER", args: operands };
  return node.kind === "call" ? { name: node.name, args: node.args } : null;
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
