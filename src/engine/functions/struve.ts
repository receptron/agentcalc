/**
 * STRUVE(v, x, [kind]): the Struve function H_v(x), or the modified Struve function L_v(x) with kind "L", of a real
 * order, as scipy.special.struve and modstruve; not an Excel or Google Sheets function. The numerics live in
 * struve-math.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { finiteOrNum, isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { numberArgs } from "./distribution-args";
import { choiceArg } from "./linear-algebra";
import { MAX_ORDER, struveValue, type StruveKind } from "./struve-math";

const KINDS: readonly StruveKind[] = ["H", "L"];
const KIND_AT = 2;
const NUMBERS = 2;

// STRUVE(v, x, [kind])
const struveHandler: FunctionHandler = (args, context) => {
  const numbers = numberArgs(args, context, NUMBERS);
  if (isSpreadsheetErrorValue(numbers)) return numbers;
  const kind = choiceArg(args, context, KIND_AT, KINDS) ?? KINDS[0];
  if (kind === undefined || isSpreadsheetErrorValue(kind)) return kind ?? NUM_ERROR;
  const [v = Number.NaN, x = Number.NaN] = numbers;
  return finiteOrNum(struveValue(v, x, kind));
};

functionRegistry.register({
  name: "STRUVE",
  category: "Mathematical",
  handler: struveHandler,
  minArgs: 2,
  maxArgs: 3,
  description: `The Struve function H_v(x), or the modified Struve function L_v(x) with kind "L", of a real order |v| ≤ ${MAX_ORDER}, as scipy.special.struve and modstruve; x < 0 only for a whole v (not an Excel function)`,
  examples: ["STRUVE(0.5, 2)", 'STRUVE(-1.5, 3, "L")'],
});
