/**
 * ARRAYFORMULA(array_formula), from Google Sheets. Sheets needs it to spill an array formula or to
 * lift a function over a range; this engine already evaluates every formula as a dynamic array, so
 * the argument's own answer is the answer: a range or array spills, one value stays one value.
 */

import { functionRegistry, requiredArg, type FunctionHandler } from "../registry";

const arrayFormulaHandler: FunctionHandler = (args, context) => (context.evaluateValue ?? context.evaluateFormula)(requiredArg(context, args, 0));

functionRegistry.register({
  name: "ARRAYFORMULA",
  handler: arrayFormulaHandler,
  minArgs: 1,
  maxArgs: 1,
  spills: true,
  description: "Google Sheets: answers an array formula's values across rows and columns; here every formula already spills, so it answers its argument",
  examples: ["ARRAYFORMULA(A1:A3*2)", 'ARRAYFORMULA(IF(A1:A3>1,"y","n"))', "ARRAYFORMULA(SUM(IF(A1:A10>5,A1:A10,0)))"],
  category: "Lookup & Reference",
});
