/**
 * The reading of an argument that is a choosing call one value decides, in a formula being calculated:
 * `chosenReading` given the evaluation the choosing functions use and the registry's test for an array
 * deciding. Each deciding argument is evaluated once, whether to test it for a table or to decide.
 */

import { isCellArray, scalarOf } from "../cellArray";
import { chosenReading, type ChosenReading } from "../chosenReading";
import { takesArgumentCount as takesCount } from "../functionArity";
import { answersTable, decidingArgumentPlaces, decidingOperands, functionRegistry, type FunctionContext } from "../registry";
import type { FormulaValue } from "../types";

type Remembered = { value: FormulaValue } | { thrown: unknown };

/** `evaluate`, each text evaluated once: a later call answers, or throws, what the first did. */
function rememberedEvaluation(evaluate: (text: string) => FormulaValue): (text: string) => FormulaValue {
  const seen = new Map<string, Remembered>();
  return (text) => {
    const remembered = seen.get(text) ?? attempt(evaluate, text);
    seen.set(text, remembered);
    if ("thrown" in remembered) throw remembered.thrown;
    return remembered.value;
  };
}

function attempt(evaluate: (text: string) => FormulaValue, text: string): Remembered {
  try {
    return { value: evaluate(text) };
  } catch (thrown) {
    return { thrown };
  }
}

/** Whether a deciding argument answers a table; one that fails does not. */
function answersTableNow(valueOf: (text: string) => FormulaValue, text: string): boolean {
  if (!answersTable(text)) return false;
  const remembered = attempt(valueOf, text);
  return "value" in remembered && isCellArray(remembered.value);
}

/** Whether an array decides the call: one written in a deciding argument (a range, an array constant),
 *  or a call there that may answer a table and does (`IF(FALSE,B1:B3,TRUE)` answers one value). */
function decidesByArray(name: string, call: string, args: string[], valueOf: (text: string) => FormulaValue): boolean {
  const operands = decidingOperands(name, call);
  if (operands.length === 0) return false;
  if (operands.some(({ kind }) => kind !== "call")) return true;
  return decidingArgumentPlaces(name, args.length).some((place) => answersTableNow(valueOf, args[place] ?? ""));
}

const takesArgumentCount = (name: string, count: number): boolean => {
  const definition = functionRegistry.get(name);
  return definition !== undefined && takesCount(definition, count);
};

/** What `arg` is read as, when it is a choosing call one value decides (`CHOOSE(2,B1:B3,TRUE)`); null otherwise. */
export function chosenOf(arg: string, context: FunctionContext): ChosenReading | null {
  const valueOf = rememberedEvaluation(context.evaluateValue ?? context.evaluateFormula);
  return chosenReading(arg, {
    evaluate: (text) => scalarOf(valueOf(text)),
    decidesByArray: (name, call, args) => decidesByArray(name, call, args, valueOf),
    takesArgumentCount,
  });
}
