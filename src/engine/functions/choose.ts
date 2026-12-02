/**
 * CHOOSE and SWITCH. Only the argument chosen is evaluated, as in Excel, so an error in another
 * one does not reach the answer. The choices are made in choiceOutcome.ts.
 */

import { chooseOutcome, switchOutcome } from "../choiceOutcome";
import { functionRegistry } from "../registry";
import { choosingHandler } from "./choosingHandler";

const MAX_CHOOSE_ARGS = 255;
// Excel: an expression and up to 126 value / result pairs, plus the default.
const MAX_SWITCH_ARGS = 254;

/** CHOOSE(index_num, value1, [value2], …). */
const chooseHandler = choosingHandler(chooseOutcome, false);

/** SWITCH(expression, value1, result1, [value2, result2], …, [default]). */
const switchHandler = choosingHandler(switchOutcome, false);

functionRegistry.register({
  name: "CHOOSE",
  readsTrailingEmpty: true,
  handler: chooseHandler,
  minArgs: 2,
  maxArgs: MAX_CHOOSE_ARGS,
  description: "Returns the value at a position in a list of values",
  examples: ['CHOOSE(2, "Low", "Mid", "High")', 'CHOOSE(WEEKDAY(A1), "Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat")'],
  category: "Lookup & Reference",
});

functionRegistry.register({
  name: "SWITCH",
  readsTrailingEmpty: true,
  handler: switchHandler,
  minArgs: 3,
  maxArgs: MAX_SWITCH_ARGS,
  description: "Returns the result for the first value equal to the expression, or a default (#N/A without one)",
  examples: ['SWITCH(A1, 1, "One", 2, "Two", "Other")'],
  category: "Logical",
});
