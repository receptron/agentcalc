// Which choice a LET binding decides in its own turn (#755): an IF or CHOOSE written bare and against its bracket whose
// first argument draws and reads nothing else, so holding that argument's value is what binding it to a name would hold.

import { unionPieces } from "./referenceAreas";
import { adjacentCallParts } from "./writtenReferenceChoice";

const DECIDED_BY_FIRST: ReadonlySet<string> = new Set(["IF", "CHOOSE"]);
// A draw spelled as the engine accepts it: RAND() empty, RANDBETWEEN(a,b) of two plain numbers.
const SCALAR_DRAW = /\bRAND\(\s*\)|\bRANDBETWEEN\(\s*-?[0-9.]+\s*,\s*-?[0-9.]+\s*\)/gi;
// What a decider may hold once its draws are struck out: plain numbers, operators and brackets.
const PLAIN_ARITHMETIC = /^[0-9.\s+\-*/^<>=()]*$/;
// A bracket around the call decides whether a function it answers is handed on, so a bracketed choice is left as written.
const BARE_CALL = /^[A-Z]/i;

/** Whether `decider` draws and reads nothing else: plain numbers (no exponent), operators, brackets, `RAND()` and
 *  `RANDBETWEEN(a,b)` of two plain numbers. */
export function drawsOnlyNumbers(decider: string): boolean {
  const struckOut = decider.replace(SCALAR_DRAW, "0");
  return struckOut !== decider && PLAIN_ARITHMETIC.test(struckOut);
}

/** The parts of `text` when it is such a choice: its name, its first argument and the rest; null for any other text. */
export function drawnChoiceParts(text: string): { name: string; decider: string; rest: string[] } | null {
  const call = BARE_CALL.test(text.trim()) ? adjacentCallParts(text) : null;
  const [decider, ...rest] = call?.args ?? [];
  if (call === null || !DECIDED_BY_FIRST.has(call.name) || decider === undefined || !drawsOnlyNumbers(decider)) return null;
  return { name: call.name, decider, rest };
}

const NUMBER_LITERAL = /^(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?$/i;
const TEXT_LITERAL = /^"(?:[^"]|"")*"$/;
const LOGICAL_LITERAL = /^(?:TRUE|FALSE)$/i;

/** Whether a choice's answer `arg` is one it hands on as written, drawing and calling nothing: an unsigned number, text or
 *  logical literal, a reference or union of references, or a name `isFunctionName` accepts. Anything else is not. */
export function answersAsWritten(arg: string, isFunctionName: (name: string) => boolean): boolean {
  const written = arg.trim();
  const isLiteral = [NUMBER_LITERAL, TEXT_LITERAL, LOGICAL_LITERAL].some((literal) => literal.test(written));
  return isLiteral || unionPieces(written) !== null || isFunctionName(written);
}
