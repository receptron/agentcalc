/**
 * What an aggregate reads for a choosing call that one value decides (`SUM(CHOOSE(2,B1:B3,TRUE))`):
 * the argument the call chooses, read as if written in its place, or the one value the call answers.
 * Excel reads it so; reading the call as a table skipped a chosen TRUE or text. The choice is the
 * one the function itself makes (choiceOutcome.ts), each deciding argument evaluated once. Pure: the
 * evaluation and the test for an array deciding are injected.
 */

import { CHOICE_OUTCOMES, type Outcome, type OutcomeOf, type ReadArgument } from "./choiceOutcome";
import type { CellValue } from "./types";
import { callParts } from "./unionCalls";
import { withoutGroupingBrackets } from "./bracketedReference";
import { findCellRefs } from "./expressionText";
import { writtenNames } from "./calledText";
import { blankedLiterals } from "./percentOperator";

/** The chosen argument as written, or the one value the call answers. `unreached` is the text read again in its place: a
 *  LET's own text, since its calculation with the names written in is read only to find a reference and does not
 *  calculate alike (an omitted binding, bound text, a union), or a choice or picker call whose decision does not settle
 *  its value; the reference or error code reached gives only the argument's identity. `answeredBlank`: a catcher's
 *  argument that answered a blank element while deciding, which a reader taking it as a value may take as that blank. */
export type ChosenReading = { kind: "argument"; text: string; unreached?: string; answeredBlank?: true } | { kind: "value"; value: CellValue };

/** A call's arguments as read by place, each evaluated at most once: its one value as the function
 *  reads it, or whether it answers a table. */
export interface PlacedArguments {
  read: ReadArgument;
  answersTable: (at: number) => boolean;
  /** Whether the argument answers a blank array element (blankElement.ts), which `read` reads as 0. */
  isBlankElement: (at: number) => boolean;
}

/** What the deciding arguments of a call are written with: an array (a range, an array constant), so
 *  it answers element by element; calls that may answer a table; or neither. */
export type DecidingKind = "array" | "calls" | "values";

export interface ChoosingSources {
  /** The call's arguments, read by place. */
  placed: (args: string[]) => PlacedArguments;
  decidingKind: (name: string, call: string) => DecidingKind;
  /** Whether an argument's text may answer a table (a call that can, an expression over one). */
  mayAnswerTable: (text: string) => boolean;
  /** Whether the function takes `count` arguments; a call it refuses is left to answer its own error. */
  takesArgumentCount: (name: string, count: number) => boolean;
  /** Whether an argument's text surely answers a table, so deciding by it would only evaluate it to find one. */
  surelyAnswersTable: (text: string) => boolean;
}

/** Whether the function accepts the call's arguments; IFS also refuses an odd number of them. */
const accepts = (name: string, args: string[], takesArgumentCount: ChoosingSources["takesArgumentCount"]): boolean =>
  takesArgumentCount(name, args.length) && (name !== "IFS" || args.length % 2 === 0);

/** An argument chosen as written; one written empty answers 0, as the call does (`IF(FALSE,1,)`). */
const chosenText = (text: string): ChosenReading =>
  text.trim() === "" ? { kind: "value", value: 0 } : { kind: "argument", text: withoutGroupingBrackets(text.trim()) };

/** Thrown while deciding when a deciding argument answers a table: the call answers element by element. */
class DecidedByArray extends Error {}

/** The reader the decision uses. With deciding calls that may answer a table, each is tested as it is
 *  read, so an argument the call never reaches (a later IFS condition) is never evaluated. */
function decidingReader(kind: DecidingKind, written: string[], placed: PlacedArguments, mayAnswerTable: (text: string) => boolean): ReadArgument {
  if (kind === "values") return placed.read;
  return (at) => {
    if (mayAnswerTable(written[at] ?? "") && placed.answersTable(at)) throw new DecidedByArray();
    return placed.read(at);
  };
}

/** Whether the first deciding argument, which every choosing function reads first, answers a table. It
 *  is tested before deciding because IFERROR catches what it reads; a failure it throws is left for the
 *  decision to meet. */
function firstAnswersTable(read: ReadArgument): boolean {
  try {
    read(0);
    return false;
  } catch (thrown) {
    return thrown instanceof DecidedByArray;
  }
}

/** The outcome, or null when a deciding argument answers a table. */
function decided(outcomeOf: OutcomeOf, written: string[], read: ReadArgument, kind: DecidingKind): Outcome | null {
  if (kind === "calls" && firstAnswersTable(read)) return null;
  try {
    return outcomeOf(written, read);
  } catch (thrown) {
    if (thrown instanceof DecidedByArray) return null;
    throw thrown;
  }
}

// Signs of a reference the cell scan may not list: a range, sheet, spill, absolute or bracketed cell.
const REFERENCE_SIGN = /[[\]:#!$]/;
const LOGICAL_NAMES: ReadonlySet<string> = new Set(["TRUE", "FALSE"]);
const READS_CELLS_BY_TEXT: ReadonlySet<string> = new Set(["INDIRECT"]);

/** Whether `text` writes no cell, name or reference read from text, so what it answers is never a reference. */
const writesNoReference = (text: string): boolean =>
  findCellRefs(text).length === 0 &&
  !REFERENCE_SIGN.test(blankedLiterals(text)) &&
  writtenNames(text).every((written) => {
    const name = written.name.toUpperCase();
    if (written.callOpen === -1) return LOGICAL_NAMES.has(name);
    return !written.isReference && !READS_CELLS_BY_TEXT.has(name);
  });

/** A catcher's first argument, which answered a blank element while deciding: marked only where no reference can be
 *  what it answers, since a blank cell a picker answers (`TAKE(A6,1)`) keeps its identity as a reference. */
const caughtBlank = (text: string): ChosenReading => {
  const chosen = chosenText(text);
  return chosen.kind === "argument" && writesNoReference(text) ? { ...chosen, answeredBlank: true } : chosen;
};

/** The functions answering their first argument's value unless it is an error: a blank is none, so one
 *  whose first argument is a blank element answers with that argument, as IF answers with the one it chooses. */
const CATCHERS: ReadonlySet<string> = new Set(["IFERROR", "IFNA"]);

/** What `text` is read as, when it is a choosing call that one value decides; null for anything else. */
export function chosenReading(text: string, sources: ChoosingSources): ChosenReading | null {
  const call = callParts(text);
  const outcomeOf = call ? CHOICE_OUTCOMES[call.name] : undefined;
  if (!call || !outcomeOf || !accepts(call.name, call.args, sources.takesArgumentCount)) return null;
  const kind = sources.decidingKind(call.name, text);
  if (kind === "array") return null;
  // Every choosing function reads its first argument first, so one surely answering a table decides by elements unread.
  if (kind === "calls" && sources.surelyAnswersTable(call.args[0] ?? "")) return null;
  const placed = sources.placed(call.args);
  const read = decidingReader(kind, call.args, placed, sources.mayAnswerTable);
  const outcome = decided(outcomeOf, call.args, read, kind);
  if (outcome === null) return null;
  if ("at" in outcome) return chosenText(call.args[outcome.at] ?? "");
  return CATCHERS.has(call.name) && placed.isBlankElement(0) ? caughtBlank(call.args[0] ?? "") : { kind: "value", value: outcome.value };
}
