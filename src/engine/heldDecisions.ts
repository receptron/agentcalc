/**
 * A choosing call whose deciding argument may answer anew when evaluated again (`IF(RAND()<0.5,A11,A1)`) is decided
 * once where it is handed on: the deciding value is held, as LET holds a value it binds, and written in its place, so
 * the call can be read ahead and answers the reference it chooses (`ISBLANK(IF(RAND()<2,A11,A1))` is TRUE).
 * Pure: evaluation, holding, which names are built in and which references name a missing sheet are injected.
 */

import { evaluatesAlike } from "./answersAlike";
import { stripOuterParens } from "./outerParens";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { isSoleReference } from "./spillCandidate";
import { callParts } from "./unionCalls";
import type { FormulaValue } from "./types";

const REFERENCE_CALL = /^(?:INDEX|OFFSET|INDIRECT|TRIMRANGE|ANCHORARRAY|XLOOKUP|TAKE|DROP)\s*\(/i;
const ODD = 2;

/** The arguments each choosing call may answer with, by place. */
const ANSWERS: Readonly<Record<string, (args: readonly string[]) => readonly string[]>> = {
  IF: (args) => args.slice(1, 3),
  IFS: (args) => args.filter((_, at) => at % ODD === 1),
  CHOOSE: (args) => args.slice(1),
  SWITCH: (args) => args.filter((_, at) => (at >= ODD && at % ODD === 0) || (at === args.length - 1 && args.length % ODD === 0)),
  IFERROR: (args) => args,
  IFNA: (args) => args,
  LET: (args) => [letAnswer(args)],
};

/** What a LET answers with: its calculation, or the value bound to the name the calculation is. */
function letAnswer(args: readonly string[]): string {
  const calculation = (args.at(-1) ?? "").trim().toUpperCase();
  const bound = args.findLastIndex((arg, at) => at % ODD === 0 && at < args.length - 1 && arg.trim().toUpperCase() === calculation);
  return bound < 0 ? (args.at(-1) ?? "") : (args[bound + 1] ?? "");
}

/** Whether `inner`, whole, is a call answering a reference it picks or names. */
function isReferenceCall(inner: string): boolean {
  const match = REFERENCE_CALL.exec(inner);
  return match !== null && closingBracket(blankedLiterals(inner), match[0].length - 1) === inner.length - 1;
}

/** Whether `text` may answer a reference: one written, a call answering one, or a choosing call or LET that may answer such an argument. */
function mayAnswerReference(text: string): boolean {
  const inner = stripOuterParens(text.trim()).trim();
  if (isSoleReference(inner) || isReferenceCall(inner)) return true;
  const call = callParts(inner);
  return call !== null && (ANSWERS[call.name]?.(call.args) ?? []).some(mayAnswerReference);
}

/** A choosing call's deciding argument, and the call written with a held value's text in its place. */
export interface DrawnDecision {
  readonly decider: string;
  readonly decidedBy: (held: string) => string;
}

/** What finding a decision needs: which names are built in, and whether a written reference is on a missing sheet. */
export interface DecisionReader {
  readonly isBuiltIn: (name: string) => boolean;
  readonly namesMissingSheet: (text: string) => boolean;
}

/** The choosing call `text` as a decision to hold: its first argument may answer anew when evaluated again, every
 *  other argument answers alike, so with the first held the call does, and an argument it may answer with may be a
 *  reference. Null for any other text, and for a call with an argument on a sheet the workbook lacks, whose #REF! is
 *  decided before anything is drawn. */
export function drawnDecision(text: string, reader: DecisionReader): DrawnDecision | null {
  const call = callParts(text);
  if (call === null || call.name === "LET") return null;
  const [decider, ...rest] = call.args;
  if (decider === undefined || evaluatesAlike(decider, reader.isBuiltIn)) return null;
  if (!rest.every((arg) => evaluatesAlike(arg, reader.isBuiltIn)) || call.args.some(reader.namesMissingSheet)) return null;
  const answers = ANSWERS[call.name]?.(call.args) ?? [];
  if (!answers.some(mayAnswerReference) || losesReference(decider, answers, reader)) return null;
  return { decider, decidedBy: (held) => `${call.name}(${[held, ...rest].join(",")})` };
}

/** Whether holding `decider`'s value would lose a reference the call may answer with: IFERROR's and IFNA's first
 *  argument is an answer too, and only a drawn decision of its own keeps its reference once held. */
const losesReference = (decider: string, answers: readonly string[], reader: DecisionReader): boolean =>
  answers.includes(decider) && mayAnswerReference(decider) && drawnDecision(decider, reader) === null;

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

const CALL_START = /[A-Za-z_][\w.]*\s*\(/y;
const NAME_CHARACTER = /[\w.!$]/;

/** The calls written in `formula` outside every bracket, by position, but one beside a range operator (`:`). */
export function topLevelCalls(formula: string): { start: number; end: number }[] {
  const blanked = blankedLiterals(formula);
  const calls: { start: number; end: number }[] = [];
  const state = { at: 0, depth: 0 };
  while (state.at < blanked.length) {
    const call = callAt(blanked, state);
    if (call !== null && !besideRange(blanked, call)) calls.push(call);
    state.at = call?.end ?? state.at + 1;
  }
  return calls;
}

/** The call starting at `state.at` outside every bracket, or null, counting brackets passed in `state`. */
function callAt(blanked: string, state: { at: number; depth: number }): { start: number; end: number } | null {
  const char = blanked[state.at] ?? "";
  if (char === "(" || char === "{") state.depth += 1;
  if (char === ")" || char === "}") state.depth -= 1;
  if (state.depth !== 0 || NAME_CHARACTER.test(blanked[state.at - 1] ?? "")) return null;
  CALL_START.lastIndex = state.at;
  const match = CALL_START.exec(blanked);
  if (match === null) return null;
  const close = closingBracket(blanked, state.at + match[0].length - 1);
  return close < 0 ? null : { start: state.at, end: close + 1 };
}

/** Whether a range operator stands next to the call, spaces aside. */
const besideRange = (blanked: string, { start, end }: { start: number; end: number }): boolean =>
  blanked.slice(0, start).trimEnd().endsWith(":") || blanked.slice(end).trimStart().startsWith(":");
