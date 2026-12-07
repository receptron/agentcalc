// Function values for generated formulas: function names and LAMBDAs written as values.

import { pick, type Random } from "./seededRandom.ts";

export const FUNCTION_NAMES = ["SUM", "ABS", "sum", "N", "T", "PI", "MAX"];
export const LAMBDAS = ["LAMBDA(x, x+1)", "LAMBDA(x,x*2)", "LAMBDA(a, b, a-b)", "LAMBDA(x, LAMBDA(y, x+y))", "LAMBDA(x, [y], x)"];

/** A function value written as one: a function's name or a LAMBDA. */
export const functionValue = (random: Random): string => pick(random, [...FUNCTION_NAMES, ...LAMBDAS]);
