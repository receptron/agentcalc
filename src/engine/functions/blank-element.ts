/**
 * ARRAY.BLANK(): how a blank element stands in a formula taken element by element (blankElement.ts).
 * Written by the engine, never by a formula.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { BLANK_ELEMENT, BLANK_ELEMENT_CALL } from "../blankElement";

const blankElementHandler: FunctionHandler = () => BLANK_ELEMENT;

functionRegistry.register({
  name: BLANK_ELEMENT_CALL.replace("()", ""),
  handler: blankElementHandler,
  minArgs: 0,
  maxArgs: 0,
  description: "A blank element of an array, read as a blank cell is; written by the engine, not by a formula",
  category: "Lookup & Reference",
  internal: true,
});
