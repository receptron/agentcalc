/**
 * A choice (IF, IFS, CHOOSE, SWITCH) decided by a draw, read whole by a function inspecting one value (ISBLANK and its
 * siblings): its decider is drawn once, a cell it picks stays that cell, so a blank one is blank, and only a value it
 * picks is calculated. Permitted: a decider that draws and reads nothing else (`drawsOnlyNumbers`), answers each one
 * cell or a value written (a literal or such a draw), at least one a cell, and other arguments written as one value, a
 * cell-like spelling only on the grid, and every sheet it names one the workbook has (a missing one is left to the
 * probe failing the whole choice, as before).
 * Anything else is no such choice. Pure: evaluation and argument counts are injected.
 */

import { CHOICE_OUTCOMES } from "./choiceOutcome";
import { drawsOnlyNumbers } from "./drawnChoiceDecider";
import { ANSWERS_AT, isGridValue, isWrittenReference, takesOwnCount, wholeCall } from "./heldDecisions";
import { soleCell } from "./blankChoice";
import { isCellArray } from "./cellArray";
import { namesOnlyKnownSheets } from "./valueCallRangeEnd";
import type { CellValue, FormulaValue } from "./types";

/** What a committed choice answers: the cell it picks, or the value it answers instead. */
export type Committed = { readonly cell: string } | { readonly value: FormulaValue };

export interface ChoiceReading {
  readonly takesArguments: (name: string, count: number) => boolean;
  readonly isSheet: (name: string) => boolean;
  readonly evaluate: (text: string) => FormulaValue;
}

const isCell = (arg: string): boolean => soleCell(arg) !== null && isWrittenReference(arg);
const isPermittedAnswer = (arg: string): boolean => isGridValue(arg) || drawsOnlyNumbers(arg);

/** The call `text` is when it is such a choice, or null. */
function committedCall(text: string, { takesArguments, isSheet }: ChoiceReading): { name: string; args: string[] } | null {
  const call = namesOnlyKnownSheets(text, isSheet) ? wholeCall(text) : null;
  const answersAt = call === null ? undefined : ANSWERS_AT[call.name];
  if (call === null || answersAt === undefined || !takesArguments(call.name, call.args.length) || !takesOwnCount(call.name, call.args.length)) return null;
  const [decider = "", ...rest] = call.args;
  const answers = rest.filter((_, at) => answersAt(at + 1, call.args.length));
  const others = rest.filter((_, at) => !answersAt(at + 1, call.args.length));
  if (!drawsOnlyNumbers(decider) || !answers.some(isCell) || !answers.every(isPermittedAnswer) || !others.every(isGridValue)) return null;
  return call;
}

// A deciding argument this reader permits answers one value; a table's first stands for it all the same.
const oneValue = (value: FormulaValue): CellValue | null => (isCellArray(value) ? (value[0]?.[0] ?? null) : value);

/** `text` decided once when it is such a choice; undefined, with nothing evaluated, for any other text. */
export function committedChoice(text: string, reading: ChoiceReading): Committed | undefined {
  const call = committedCall(text, reading);
  const outcomeOf = call === null ? undefined : CHOICE_OUTCOMES[call.name];
  if (call === null || outcomeOf === undefined) return undefined;
  const outcome = outcomeOf(call.args, (at) => oneValue(reading.evaluate(call.args[at] ?? "")));
  if ("value" in outcome) return { value: outcome.value };
  const chosen = call.args[outcome.at] ?? "";
  const cell = isCell(chosen) ? soleCell(chosen) : null;
  return cell === null ? { value: reading.evaluate(chosen) } : { cell };
}
