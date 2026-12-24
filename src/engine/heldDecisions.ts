/**
 * A choosing call whose deciding argument may answer anew when evaluated again (`IF(RAND()<0.5,A11,A1)`) is decided
 * once where it is handed on: the deciding value is held, as LET holds a value it binds, and written in its place, so
 * the call can be read ahead and answers the reference it chooses (`ISBLANK(IF(RAND()<2,A11,A1))` is TRUE).
 * Pure: evaluation, holding, and what the workbook knows of names, sheets and argument counts are injected.
 */

import { evaluatesAlike } from "./answersAlike";
import { parseFunctionArgs } from "./expressionText";
import { stripOuterParens } from "./outerParens";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { isSoleReference } from "./spillCandidate";
import type { FormulaValue } from "./types";

const PAIR = 2;
const CATCHERS = new Set(["IFERROR", "IFNA"]);

/** The arguments each choosing call may answer with, by place. */
const ANSWERS: Readonly<Record<string, (args: readonly string[]) => readonly string[]>> = {
  IF: (args) => args.slice(1, 3),
  IFS: (args) => args.filter((_, at) => at % PAIR === 1),
  CHOOSE: (args) => args.slice(1),
  SWITCH: (args) => args.filter((_, at) => (at >= PAIR && at % PAIR === 0) || (at === args.length - 1 && args.length % PAIR === 0)),
  IFERROR: (args) => args,
  IFNA: (args) => args,
};

/** The argument a reference call answers a part of, by place; INDIRECT answers the reference its text names. */
const REFERENCE_PLACE: Readonly<Record<string, number>> = { INDEX: 0, OFFSET: 0, TAKE: 0, DROP: 0, TRIMRANGE: 0, ANCHORARRAY: 0, XLOOKUP: 2 };

const CALL_NAME = /^([A-Za-z_][\w.]*)\s*\(/;

/** A call that is `text` whole, brackets around it aside: its name and arguments; or null. */
export function wholeCall(text: string): { name: string; args: string[] } | null {
  const call = stripOuterParens(text.trim()).trim();
  const match = CALL_NAME.exec(call);
  const open = match === null ? -1 : match[0].length - 1;
  if (match === null || closingBracket(blankedLiterals(call), open) !== call.length - 1) return null;
  return { name: (match[1] ?? "").toUpperCase(), args: parseFunctionArgs(call.slice(open + 1, -1)) };
}

/** Whether `text` answers a reference in one of the forms taken: a reference written, a reference call over one
 *  written (or INDIRECT), or a choosing call that may answer such a form. Any other form is taken as a value. */
function answersReference(text: string): boolean {
  if (isSoleReference(stripOuterParens(text.trim()).trim())) return true;
  const call = wholeCall(text);
  if (call === null) return false;
  const place = REFERENCE_PLACE[call.name];
  if (call.name === "INDIRECT" || place !== undefined) return place === undefined || isSoleReference(stripOuterParens((call.args[place] ?? "").trim()).trim());
  return (ANSWERS[call.name]?.(call.args) ?? []).some(answersReference);
}

/** A choosing call's deciding argument, and the call written with a held value's text in its place. */
export interface DrawnDecision {
  readonly decider: string;
  readonly decidedBy: (held: string) => string;
}

/** What finding a decision needs to know of the workbook. */
export interface DecisionReader {
  readonly isBuiltIn: (name: string) => boolean;
  readonly namesMissingSheet: (text: string) => boolean;
  readonly takesArguments: (name: string, count: number) => boolean;
  readonly namesFunction: (text: string) => boolean;
}

/** The choosing call `text` as a decision to hold, or null. Held: a call taking its count of arguments, whose first
 *  argument may answer anew, whose other arguments answer alike and name no missing sheet, no answer of which is a
 *  function, and one answer of which is a reference (answersReference). A catcher's first argument is an answer too,
 *  so a catcher is held only when that argument is itself such a decision, whose own decision is held instead. */
export function drawnDecision(text: string, reader: DecisionReader): DrawnDecision | null {
  const call = wholeCall(text);
  const answers = call === null ? undefined : ANSWERS[call.name]?.(call.args);
  if (call === null || answers === undefined || !reader.takesArguments(call.name, call.args.length)) return null;
  const [decider, ...rest] = call.args;
  if (decider === undefined || evaluatesAlike(decider, reader.isBuiltIn)) return null;
  if (!rest.every((arg) => evaluatesAlike(arg, reader.isBuiltIn)) || call.args.some(reader.namesMissingSheet)) return null;
  if (answers.some(reader.namesFunction) || !answers.some(answersReference)) return null;
  if (CATCHERS.has(call.name) && drawnDecision(decider, reader) === null) return null;
  return { decider, decidedBy: (held) => `${call.name}(${[held, ...rest].join(",")})` };
}

/** How a decision is held: its deciding argument's value, and the text standing for a value while it is held. */
export interface Holding {
  readonly evaluate: (text: string) => FormulaValue;
  readonly hold: (value: FormulaValue) => string;
}

/** `text` with its drawn decision held, or `text` itself when it is none. A deciding argument that is itself such a
 *  choice is written with its own decision held, so the reference it chooses stays one (`IFERROR(IF(RAND()<2,A11,A1),A2)`). */
export function decisionHeld(text: string, reader: DecisionReader, holding: Holding): string {
  const decision = drawnDecision(text, reader);
  if (decision === null) return text;
  const inner = drawnDecision(decision.decider, reader);
  return decision.decidedBy(inner === null ? holding.hold(holding.evaluate(decision.decider)) : decisionHeld(decision.decider, reader, holding));
}

/** A part of a formula, by position. */
export interface Span {
  readonly start: number;
  readonly end: number;
}

const CALL_START = /[A-Za-z_][\w.]*\s*\(/y;
const NAME_CHARACTER = /[\w.!$]/;

/** The calls written in `formula` outside every call and array, brackets that only group looked into, by position;
 *  but one beside a range operator (`:`). None for a formula with a call left open. */
export function topLevelCalls(formula: string): Span[] {
  const blanked = blankedLiterals(formula);
  const calls: Span[] = [];
  const state = { at: 0, arrays: 0, open: false };
  while (state.at < blanked.length && !state.open) {
    const call = callAt(blanked, state);
    if (call !== null && !besideRange(blanked, call)) calls.push(call);
    state.at = call?.end ?? state.at + 1;
  }
  return state.open ? [] : calls;
}

/** The call starting at `state.at` outside every array, or null, counting the arrays passed in `state`. */
function callAt(blanked: string, state: { at: number; arrays: number; open: boolean }): Span | null {
  const char = blanked[state.at] ?? "";
  if (char === "{") state.arrays += 1;
  if (char === "}") state.arrays -= 1;
  if (state.arrays !== 0 || NAME_CHARACTER.test(blanked[state.at - 1] ?? "")) return null;
  CALL_START.lastIndex = state.at;
  const match = CALL_START.exec(blanked);
  if (match === null) return null;
  const close = closingBracket(blanked, state.at + match[0].length - 1);
  state.open = close < 0;
  return close < 0 ? null : { start: state.at, end: close + 1 };
}

/** Whether a range operator stands next to the call, spaces and brackets aside. */
const besideRange = (blanked: string, { start, end }: Span): boolean =>
  blanked
    .slice(0, start)
    .replace(/[\s(]*$/, "")
    .endsWith(":") ||
  blanked
    .slice(end)
    .replace(/^[\s)]*/, "")
    .startsWith(":");
