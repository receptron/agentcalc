// Which catcher a LET binding reads with its first argument bound just before it (#915): an IFERROR or IFNA whose
// first argument may answer anew and which falls back to a reference written, so binding the first argument by a name
// of its own holds the draw once and leaves the catcher to answer the reference it falls back to.

import { evaluatesAlike } from "./answersAlike";
import { choosesCallables, type IsFunctionName } from "./functionValues";
import { isWrittenReference } from "./heldDecisions";
import { writtenLambda } from "./nameBinding";
import { writesUnion } from "./unionArguments";
import { adjacentCallParts } from "./writtenReferenceChoice";

const CATCHERS: ReadonlySet<string> = new Set(["IFERROR", "IFNA"]);
// A bracket around the call is left as written, as a bracketed choice is.
const BARE_CALL = /^[A-Z]/i;

/** A catcher's name, its first argument and the reference it falls back to. */
export interface DrawnCatcher {
  name: string;
  first: string;
  fallback: string;
}

/** What deciding whether a first argument is bound alone needs to know of the workbook. */
export interface CatcherReader {
  readonly isBuiltIn: (name: string) => boolean;
  readonly isFunctionName: IsFunctionName;
}

/** Whether `first` binds as text standing for one value or reference: no LAMBDA (whatever its parameters), choice among
 *  functions or union, which a binding keeps as written or refuses. */
const bindsAsOneThing = (first: string, reader: CatcherReader): boolean =>
  writtenLambda(first) === null && !choosesCallables(first, reader.isFunctionName) && !writesUnion(first);

/** The parts of `text` when it is IFERROR or IFNA written bare and against its bracket, of two arguments: a first that
 *  may answer anew (`evaluatesAlike` refuses it) and binds as one thing, and a fallback that is a reference written on
 *  the grid (`A2`, `A2:A3`, `Sheet2!A1`). Null for any other text. */
export function drawnCatcherParts(text: string, reader: CatcherReader): DrawnCatcher | null {
  const call = BARE_CALL.test(text.trim()) ? adjacentCallParts(text) : null;
  const [first, fallback, ...rest] = call?.args ?? [];
  if (call === null || !CATCHERS.has(call.name) || first === undefined || fallback === undefined || rest.length > 0) return null;
  if (evaluatesAlike(first, reader.isBuiltIn) || !isWrittenReference(fallback) || !bindsAsOneThing(first, reader)) return null;
  return { name: call.name, first, fallback };
}
