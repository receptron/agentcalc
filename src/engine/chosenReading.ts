/**
 * What an aggregate reads for a choosing call that one value decides (`SUM(CHOOSE(2,B1:B3,TRUE))`):
 * the argument the call chooses, read as if written in its place, or the one value the call answers.
 * Excel reads it so; reading the call as a table skipped a chosen TRUE or text. The choice is the
 * one the function itself makes (choiceOutcome.ts), each deciding argument evaluated once. Pure: the
 * evaluation and the test for an array deciding are injected.
 */

import { CHOICE_OUTCOMES, type ScalarEvaluate } from "./choiceOutcome";
import type { CellValue } from "./types";
import { callParts } from "./unionCalls";

/** The chosen argument as written, or the one value the call answers. */
export type ChosenReading = { kind: "argument"; text: string } | { kind: "value"; value: CellValue };

export interface ChoosingSources {
  /** A deciding argument's value, as the function reads it. */
  evaluate: ScalarEvaluate;
  /** Whether an array decides the call (`IF(A1:A3>0,…)`), so it answers element by element. */
  decidesByArray: (name: string, call: string, args: string[]) => boolean;
  /** Whether the function takes `count` arguments; a call it refuses is left to answer its own error. */
  takesArgumentCount: (name: string, count: number) => boolean;
}

/** Whether the function accepts the call's arguments; IFS also refuses an odd number of them. */
const accepts = (name: string, args: string[], takesArgumentCount: ChoosingSources["takesArgumentCount"]): boolean =>
  takesArgumentCount(name, args.length) && (name !== "IFS" || args.length % 2 === 0);

/** An argument chosen as written; one written empty answers 0, as the call does (`IF(FALSE,1,)`). */
const chosenText = (text: string): ChosenReading => (text.trim() === "" ? { kind: "value", value: 0 } : { kind: "argument", text: text.trim() });

/** What `text` is read as, when it is a choosing call that one value decides; null for anything else. */
export function chosenReading(text: string, { evaluate, decidesByArray, takesArgumentCount }: ChoosingSources): ChosenReading | null {
  const call = callParts(text);
  const outcomeOf = call ? CHOICE_OUTCOMES[call.name] : undefined;
  if (!call || !outcomeOf || !accepts(call.name, call.args, takesArgumentCount) || decidesByArray(call.name, text, call.args)) return null;
  const outcome = outcomeOf(call.args, evaluate);
  return "value" in outcome ? { kind: "value", value: outcome.value } : chosenText(call.args[outcome.at] ?? "");
}
