/**
 * A call that answers one of its arguments as written, so may answer a union of references: LET's
 * calculation, the argument IF, IFS, CHOOSE or SWITCH chooses (`SUM(IF(A9>0,(A1,B1),C1))`). Which is
 * read by evaluating the conditions, index or case values through `evaluate`, as the call would. Pure.
 */

import { stripOuterParens } from "./outerParens";
import { bracketedOperand } from "./numberOperand";
import { parseFunctionArgs, renderOperand } from "./expressionText";
import { hasInvalidParameter, isAcceptedLetBinding, parseLambda, substituteNames, type Binding } from "./nameBinding";
import { chooseOutcome, ifOutcome, ifsOutcome, switchOutcome, type OutcomeOf, type ReadArgument } from "./choiceOutcome";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { isUnion } from "./referenceAreas";
import { isSoleReference } from "./spillCandidate";
import { writesUnion } from "./unionArguments";
import type { FormulaValue } from "./types";
import type { ReferenceOf } from "./referenceOf";
import { isCellArray } from "./cellArray";

/** What a condition or an index evaluates to, a failure as an error value. */
export type Evaluate = (text: string) => FormulaValue | null;

/** Whether a value may answer a union as written (`mayAnswerUnion`); a text it rules out is not probed for one. */
export type MayAnswerUnion = (text: string) => boolean;

const ANY_TEXT: MayAnswerUnion = () => true;

const CHOOSING_CALL = /^(LET|IF|IFS|CHOOSE|SWITCH|IFERROR|IFNA)\s*\(/i;

/** The choosing call `text` is, whole: its name and its arguments; or null. */
export function callParts(text: string): { name: string; args: string[] } | null {
  const call = stripOuterParens(text);
  const match = CHOOSING_CALL.exec(call);
  const open = match ? match[0].length - 1 : -1;
  if (!match || closingBracket(blankedLiterals(call), open) !== call.length - 1) return null;
  return { name: (match[1] ?? "").toUpperCase(), args: parseFunctionArgs(call.slice(open + 1, -1)) };
}

/** A number, logical value or text written as a formula reads it, text as the engine's own literal;
 *  null for anything else (an error, a table). */
function writtenValue(value: FormulaValue | null): string | null {
  if (typeof value === "number") return Number.isFinite(value) ? bracketedOperand(value) : null;
  if (typeof value === "string") return renderOperand(value);
  return typeof value === "boolean" ? (value ? "TRUE" : "FALSE") : null;
}

/** Whether a LET binding's value is written into its calculation where a union is looked for, so the bindings after it are read. */
export const writesBindingValue = (value: FormulaValue | null): boolean => writtenValue(value) !== null;

/** How a LET's names are written in place, where the union reading brackets a reference: a reference
 *  as LET itself writes it, a choosing call as the argument it picks, and a value only when its text
 *  cannot answer a table (a table of one cell evaluates to its one value, which reads otherwise). */
export interface InPlaceWriting {
  mayAnswerTable: (text: string) => boolean;
  /** The reference a bound call answers (`INDEX(A1:A5,3)` → `A3`), or null; left out, none is. */
  referenceOf?: ReferenceOf;
}

/** The single reference `written` answers through `inPlace`'s reader, or null. */
function answeredReference(written: string, inPlace?: InPlaceWriting): string | null {
  const reference = inPlace?.referenceOf?.(written) ?? null;
  return reference !== null && isSoleReference(reference) ? reference : null;
}

/** The argument a choosing call `written` answers with, as written and out of its brackets, and a
 *  LET's calculation with its names written in; null for anything else or when nothing decides. */
function chosenInPlace(written: string, evaluate: Evaluate, inPlace: InPlaceWriting): string | null {
  const call = callParts(written);
  if (call === null) return null;
  const chosen = call.name === "LET" ? letCalculation(call.args, evaluate, inPlace) : chosenAnswer(written, evaluate);
  return chosen === null ? null : stripOuterParens(chosen);
}

/** A name a choice binds to a LAMBDA with a parameter that is no valid name: LET binds it, but it has no text to write in. */
interface UnwritableLambda {
  name: string;
  unwritableLambda: true;
}

type BindingReading = Binding | UnwritableLambda | null;

/** What a LET name stands for while its calculation is read, or null when it cannot be written: a
 *  LAMBDA, inlined where called; a reference or union as written; any other value evaluated once and
 *  written as its number, logical value or text, so `LET(x,RAND(),x=x)` reads one draw, as LET does. */
function bindingOf(name: string, written: string, evaluate: Evaluate, inPlace?: InPlaceWriting, mayAnswer: MayAnswerUnion = ANY_TEXT): BindingReading {
  const lambda = parseLambda(written);
  if (lambda) return { name, lambda };
  if (inPlace && isSoleReference(stripOuterParens(written))) return { name, text: stripOuterParens(written) };
  const chosen = inPlace ? chosenInPlace(written, evaluate, inPlace) : null;
  if (chosen !== null && hasInvalidParameter(chosen)) return { name, unwritableLambda: true };
  if (chosen !== null) return bindingOf(name, chosen, evaluate, inPlace, mayAnswer);
  const reference = answeredReference(written, inPlace);
  if (reference !== null) return { name, text: reference };
  if (isSoleReference(written) || isUnion(written)) return { name, text: `(${written.trim()})` };
  const union = writesUnion(written) && mayAnswer(written) ? unionAnsweredBy(written, evaluate, mayAnswer) : null;
  if (union !== null) return { name, text: `(${union})` };
  if (inPlace?.mayAnswerTable(written)) return null;
  const value = writtenValue(evaluate(written));
  return value === null ? null : { name, text: value };
}

/** LET's calculation with each name written in, or null for a malformed LET or a value that cannot be written. */
function letCalculation(args: string[], evaluate: Evaluate, inPlace?: InPlaceWriting, mayAnswer: MayAnswerUnion = ANY_TEXT): string | null {
  if (args.length < 3 || args.length % 2 === 0) return null;
  const pairs = Array.from({ length: (args.length - 1) / 2 }, (_, index) => ({ name: args[2 * index] ?? "", written: args[2 * index + 1] ?? "" }));
  if (!pairs.every(isAcceptedLetBinding)) return null;
  const bound: BoundNames = { written: [], probed: [] };
  const allWritten = pairs.every(({ name, written }) => {
    const text = writtenAlike(written, bound);
    const binding = text === null ? null : bindingOf(name, text, evaluate, inPlace, mayAnswer);
    if (binding === null) return false;
    const isUnwritable = "unwritableLambda" in binding;
    bound.probed.push(isUnwritable ? { name, lambda: PROBE_LAMBDA } : binding);
    if (!isUnwritable) bound.written.push(binding);
    return true;
  });
  return allWritten ? writtenAlike(args.at(-1) ?? "", bound) : null;
}

/** The names a LET has bound so far: as written in, an unwritable LAMBDA left out; and with that LAMBDA bound as a probe. */
interface BoundNames {
  written: Binding[];
  probed: Binding[];
}

// Every LAMBDA bound to a name is written into the same places, so a text this one leaves unchanged any other leaves too.
const PROBE_LAMBDA = { params: [], body: "0" };

/** `text` with the bound names written in, or null where an unwritable LAMBDA would be written into it. */
function writtenAlike(text: string, bound: BoundNames): string | null {
  const written = substituteNames(text, bound.written);
  if (bound.probed.length === bound.written.length) return written;
  return written === substituteNames(text, bound.probed) ? written : null;
}

/** The LET call `text` is, with its names written into its calculation as they read in place
 *  (`LET(x,B1,x)` → `B1`), or null for any other text, a malformed LET, or a value bound that cannot be
 *  written (text, an error, a table). A choosing call bound is decided here and evaluated again when
 *  it picks no reference, so `evaluate` must answer alike each time. */
export function letWrittenInPlace(text: string, evaluate: Evaluate, writing: InPlaceWriting): string | null {
  const call = callParts(text);
  return call?.name === "LET" ? letCalculation(call.args, evaluate, writing) : null;
}

/** Thrown while a call is read when a deciding value decides nothing here. */
class DecidesNothing extends Error {}

/** Each deciding argument evaluated once, as the call would; a table, which the call decides by
 *  element, ends the reading. */
const oneValueReader =
  (args: string[], evaluate: Evaluate): ReadArgument =>
  (at) => {
    const value = evaluate(args[at] ?? "");
    if (isCellArray(value)) throw new DecidesNothing();
    return value;
  };

/** The argument `outcomeOf` chooses, as written, or null when it answers a value instead. */
const chosenBy =
  (outcomeOf: OutcomeOf) =>
  (args: string[], evaluate: Evaluate): string | null => {
    try {
      const outcome = outcomeOf(args, oneValueReader(args, evaluate));
      return "at" in outcome ? (args[outcome.at] ?? null) : null;
    } catch (thrown) {
      if (thrown instanceof DecidesNothing) return null;
      throw thrown;
    }
  };

const chooseChosen = chosenBy(chooseOutcome);

const CHOOSERS: Record<string, (args: string[], evaluate: Evaluate, mayAnswer: MayAnswerUnion) => string | null> = {
  LET: (args, evaluate, mayAnswer) => letCalculation(args, evaluate, undefined, mayAnswer),
  IF: chosenBy(ifOutcome),
  IFS: chosenBy(ifsOutcome),
  CHOOSE: (args, evaluate) => (args.length > 1 ? chooseChosen(args, evaluate) : null),
  SWITCH: chosenBy(switchOutcome),
};

/** The argument a choosing call answers with, as written; null when there is none to read. */
const chosenArgument = (name: string, args: string[], evaluate: Evaluate, mayAnswer: MayAnswerUnion): string | null =>
  CHOOSERS[name]?.(args, evaluate, mayAnswer) ?? null;

/** The argument `text` answers with as written, through IF, IFS, CHOOSE and SWITCH calls, each
 *  choosing by its condition, index or case values; through LET only to a union, as LET's names stand
 *  for values. Null when `text` is no such call or nothing decides. Each condition is evaluated once,
 *  so the caller writes the answer in the call's place rather than evaluating the call again. A LET `mayAnswer` rules
 *  out, which can answer only a value, is not read, so its bindings are evaluated once, where the LET is. */
export function chosenAnswer(text: string, evaluate: Evaluate, mayAnswer: MayAnswerUnion = ANY_TEXT): string | null {
  if (isUnion(text)) return text;
  const call = callParts(text);
  if (call?.name === "LET" && !mayAnswer(text)) return null;
  const chosen = call ? chosenArgument(call.name, call.args, evaluate, mayAnswer) : null;
  if (call === null || chosen === null || chosen.trim() === "") return null;
  const deeper = chosenAnswer(chosen, evaluate, mayAnswer);
  if (call.name === "LET") return deeper !== null && isUnion(deeper) ? deeper : null;
  return deeper ?? chosen;
}

/** The union `text` answers, written out, or null. */
export function unionAnsweredBy(text: string, evaluate: Evaluate, mayAnswer: MayAnswerUnion = ANY_TEXT): string | null {
  const answer = chosenAnswer(text, evaluate, mayAnswer);
  return answer !== null && isUnion(answer) ? answer : null;
}
