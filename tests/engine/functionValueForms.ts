// Generated formulas over function values: function names and LAMBDAs written as values, called, chosen by IF or
// CHOOSE, bound by LET or a LAMBDA parameter, and handed to the LAMBDA helpers, beside values and references.

import { pick, type Random } from "./seededRandom.ts";

export const FUNCTION_NAMES = ["SUM", "ABS", "sum", "N", "T", "PI", "MAX"];
export const LAMBDAS = ["LAMBDA(x, x+1)", "LAMBDA(x,x*2)", "LAMBDA(a, b, a-b)", "LAMBDA(x, LAMBDA(y, x+y))", "LAMBDA(x, [y], x)"];
export const VALUES = ["5", "-3", "A1", "B1", "A1:A2", '"x"', "TRUE", "{1,2}", "LOG10", "XYZ1", "(1+2)"];
const ARGUMENTS = ["1", "-2", "A1", "{1,2}", '"a"', ""];
const NAMES = ["f", "g", "n", "t", "sum", "x"];

/** A function value written as one: a function's name or a LAMBDA. */
export const functionValue = (random: Random): string => pick(random, [...FUNCTION_NAMES, ...LAMBDAS]);

/** Something written where a function value may stand: a function value, a value or a reference. */
const operand = (random: Random): string => (random() < 0.6 ? functionValue(random) : pick(random, VALUES));

type Form = (x: string, y: string, arg: string, name: string) => string;

const AS_VALUES: Form[] = [
  (x) => x,
  (x) => `(${x})`,
  (x) => `${x}+1`,
  (x) => `1+${x}`,
  (x) => `${x}&"a"`,
  (x) => `-${x}`,
  (x) => `ABS(${x})`,
  (x) => `CONCAT(${x},"a")`,
  (x) => `SUM(${x},1)`,
  (x) => `TYPE(${x})`,
  (x) => `ISERROR(${x})`,
  (x) => `ISERR(${x})`,
  (x) => `ERROR.TYPE(${x})`,
  (x) => `ISNUMBER(${x})`,
  (x) => `ISREF(${x})`,
  (x) => `N(${x})`,
  (x) => `INDEX(${x},1)`,
  (x) => `IF(TRUE,${x})`,
  (x) => `IF(FALSE,1,${x})`,
  (x) => `IFERROR(${x},"e")`,
  (x) => `CHOOSE(1,${x})`,
];

const CALLS: Form[] = [
  (x, _y, arg) => `${x}(${arg})`,
  (x, _y, arg) => `(${x})(${arg})`,
  (x, _y, arg) => `${x}(${arg})(${arg})`,
  (x, y, arg) => `IF(TRUE,${x},${y})(${arg})`,
  (x, y, arg) => `IF(FALSE,${x},${y})(${arg})`,
  (x, y, arg) => `CHOOSE(2,${x},${y})(${arg})`,
  (x, _y, arg) => `IF(TRUE,${x})(${arg})`,
  (x, _y, arg, name) => `LET(${name},${x},${name}(${arg}))`,
  (x, _y, _arg, name) => `LET(${name},${x},${name})`,
  (x, _y, _arg, name) => `LET(${name},${x},${name}+1)`,
  (x, _y, arg) => `LAMBDA(f,f(${arg}))(${x})`,
  (x) => `LAMBDA(f,f)(${x})`,
  (x, y, arg) => `LAMBDA(k,IF(k,${x},${y}))(TRUE)(${arg})`,
  (x, y, arg, name) => `LET(${name},IF(FALSE,${x},${y}),${name}(${arg}))`,
];

const HELPERS: Form[] = [
  (x) => `MAP({1,2},${x})`,
  (x) => `REDUCE(0,{1,2},${x})`,
  (x) => `SCAN(0,{1,2},${x})`,
  (x) => `BYROW({1,2;3,4},${x})`,
  (x) => `BYCOL({1,2;3,4},${x})`,
  (x) => `MAKEARRAY(2,2,${x})`,
  (x, _y, _arg, name) => `LET(${name},${x},MAP({1,-2},${name}))`,
  (x) => `GROUPBY({"a";"b"},{1;2},${x},0,0)`,
  (x) => `ROLLING({1,2,3},2,${x})`,
];

const BOUND_NAMES: Form[] = [
  (_x, _y, _arg, name) => `LET(${name},5,${name}+1)`,
  (_x, _y, _arg, name) => `MAP({1,2},LAMBDA(${name},${name}*2))`,
  (_x, _y, _arg, name) => `LAMBDA(${name},${name}+1)(3)`,
  (_x, _y, _arg, name) => `LET(${name},LAMBDA(v,v*3),${name}(2))`,
  (x, _y, _arg, name) => `LET(${name},${x},TYPE(${name}))`,
  () => "LET(f,LAMBDA(g,n,IF(n>3,n,g(g,n+1))),f(f,1))",
];

/** The forms by the rule each exercises. */
export const FORMS = { asValues: AS_VALUES, calls: CALLS, helpers: HELPERS, boundNames: BOUND_NAMES };

/** One generated formula of the given forms. */
export function generatedFormula(random: Random, forms: readonly Form[] = [...AS_VALUES, ...CALLS, ...HELPERS, ...BOUND_NAMES]): string {
  const form = pick(random, forms);
  return `=${form(operand(random), operand(random), pick(random, ARGUMENTS), pick(random, NAMES))}`;
}
