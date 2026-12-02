/**
 * The reading of an argument that is a choosing call one value decides, in a formula being calculated:
 * `chosenReading` given the evaluation the choosing functions use and the registry's test for an array
 * deciding. Each deciding argument is evaluated at most once, to test it for a table and to decide.
 */

import { isCellArray, scalarOf } from "../cellArray";
import { chosenReading, type ChosenReading, type DecidingKind, type PlacedArguments } from "../chosenReading";
import { takesArgumentCount as takesCount } from "../functionArity";
import { answersTable, decidingOperands, functionRegistry, type FunctionContext } from "../registry";
import type { FormulaValue } from "../types";

type Remembered = { value: FormulaValue } | { thrown: unknown };

function attempt(evaluate: (text: string) => FormulaValue, text: string): Remembered {
  try {
    return { value: evaluate(text) };
  } catch (thrown) {
    return { thrown };
  }
}

/** `args` read by place, each evaluated once even where two are written alike (a volatile call draws
 *  once per argument): a later read answers, or throws, what the first did. */
export function placedArguments(args: string[], evaluate: (text: string) => FormulaValue): PlacedArguments {
  const seen = new Map<number, Remembered>();
  const rememberedAt = (at: number): Remembered => {
    const remembered = seen.get(at) ?? attempt(evaluate, args[at] ?? "");
    seen.set(at, remembered);
    return remembered;
  };
  return {
    read: (at) => {
      const remembered = rememberedAt(at);
      if ("thrown" in remembered) throw remembered.thrown;
      return scalarOf(remembered.value);
    },
    answersTable: (at) => {
      const remembered = rememberedAt(at);
      return "value" in remembered && isCellArray(remembered.value);
    },
  };
}

/** What a call's deciding arguments are written with: a range or an array constant, calls that may
 *  answer a table (`IF(FALSE,B1:B3,TRUE)` answers one value), or neither. */
function decidingKind(name: string, call: string): DecidingKind {
  const operands = decidingOperands(name, call);
  if (operands.length === 0) return "values";
  return operands.some(({ kind }) => kind !== "call") ? "array" : "calls";
}

const takesArgumentCount = (name: string, count: number): boolean => {
  const definition = functionRegistry.get(name);
  return definition !== undefined && takesCount(definition, count);
};

/** What `arg` is read as, when it is a choosing call one value decides (`CHOOSE(2,B1:B3,TRUE)`); null otherwise. */
export function chosenOf(arg: string, context: FunctionContext): ChosenReading | null {
  const evaluate = context.evaluateValue ?? context.evaluateFormula;
  return chosenReading(arg, { placed: (args) => placedArguments(args, evaluate), decidingKind, mayAnswerTable: answersTable, takesArgumentCount });
}
