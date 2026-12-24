/**
 * A choosing call whose deciding argument may answer anew when evaluated again (`IF(RAND()<0.5,A11,A1)`) is decided
 * once where it is handed on: the deciding value is held, as LET holds a value it binds, and written in its place, so
 * the call can be read ahead and answers the reference it chooses (`ISBLANK(IF(RAND()<2,A11,A1))` is TRUE).
 * Pure: which names are built in and which references name a missing sheet are injected.
 */

import { evaluatesAlike } from "./answersAlike";
import { stripOuterParens } from "./outerParens";
import { isSoleReference } from "./spillCandidate";
import { callParts } from "./unionCalls";

const DECIDED_BY_FIRST: ReadonlySet<string> = new Set(["IF", "IFS", "CHOOSE", "SWITCH", "IFERROR", "IFNA"]);
const REFERENCE_CALL = /^(?:INDEX|OFFSET|INDIRECT|TRIMRANGE|ANCHORARRAY|XLOOKUP|TAKE|DROP)\s*\(/i;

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

/** Whether `text` may answer a reference: one written, a call answering one, or a choosing call or LET answering
 *  such an argument (its first argument left out, as it decides or binds). */
function mayAnswerReference(text: string): boolean {
  const inner = stripOuterParens(text.trim()).trim();
  if (isSoleReference(inner) || REFERENCE_CALL.test(inner)) return true;
  return callParts(inner)?.args.slice(1).some(mayAnswerReference) ?? false;
}

/** The choosing call `text` as a decision to hold: its first argument may answer anew when evaluated again, every
 *  other argument answers alike, so with the first held the call does, and one of them may be a reference. Null for
 *  any other text, and for a call with an argument on a sheet the workbook lacks, whose #REF! is decided before anything
 *  is drawn. */
export function drawnDecision(text: string, reader: DecisionReader): DrawnDecision | null {
  const call = callParts(text);
  if (call === null || !DECIDED_BY_FIRST.has(call.name)) return null;
  const [decider, ...rest] = call.args;
  if (decider === undefined || evaluatesAlike(decider, reader.isBuiltIn) || !rest.some(mayAnswerReference)) return null;
  if (!rest.every((arg) => evaluatesAlike(arg, reader.isBuiltIn)) || call.args.some(reader.namesMissingSheet)) return null;
  return { decider, decidedBy: (held) => `${call.name}(${[held, ...rest].join(",")})` };
}
