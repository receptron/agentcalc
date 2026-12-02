/**
 * The reading of an argument that is a choosing call one value decides, in a formula being calculated:
 * `chosenReading` given the context's evaluation and the registry's test for an array deciding.
 */

import { chosenReading, type ChosenReading } from "../chosenReading";
import { liftedOperands, type FunctionContext } from "../registry";

const decidesByArray = (name: string, call: string): boolean => liftedOperands(name, call).length > 0;

/** What `arg` is read as, when it is a choosing call one value decides (`CHOOSE(2,B1:B3,TRUE)`); null otherwise. */
export const chosenOf = (arg: string, context: FunctionContext): ChosenReading | null =>
  context.evaluateValue ? chosenReading(arg, { evaluate: context.evaluateValue, decidesByArray }) : null;
