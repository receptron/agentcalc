/**
 * The reading of an argument that is a choosing call one value decides, in a formula being calculated:
 * `chosenReading` given the evaluation the choosing functions use and the registry's test for an array deciding.
 */

import { chosenReading, type ChosenReading } from "../chosenReading";
import { takesArgumentCount as takesCount } from "../functionArity";
import { functionRegistry, liftedOperands, type FunctionContext } from "../registry";

const decidesByArray = (name: string, call: string): boolean => liftedOperands(name, call).length > 0;

const takesArgumentCount = (name: string, count: number): boolean => {
  const definition = functionRegistry.get(name);
  return definition !== undefined && takesCount(definition, count);
};

/** What `arg` is read as, when it is a choosing call one value decides (`CHOOSE(2,B1:B3,TRUE)`); null otherwise. */
export const chosenOf = (arg: string, context: FunctionContext): ChosenReading | null =>
  chosenReading(arg, { evaluate: context.evaluateFormula, decidesByArray, takesArgumentCount });
