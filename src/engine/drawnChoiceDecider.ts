// Which choice a LET binding decides in its own turn (#755): an IF or CHOOSE written bare and against its bracket whose
// first argument draws and reads nothing else, so holding that argument's value is what binding it to a name would hold.

import { unionPieces } from "./referenceAreas";
import { adjacentCallParts } from "./writtenReferenceChoice";

const DECIDED_BY_FIRST: ReadonlySet<string> = new Set(["IF", "CHOOSE"]);
const PLAIN_NUMBER = String.raw`\d+(?:\.\d+)?`;
// A draw spelled as the engine accepts it: RAND() empty, RANDBETWEEN(a,b) of two plain numbers.
const DRAW = String.raw`RAND\(\s*\)|RANDBETWEEN\(\s*-?${PLAIN_NUMBER}\s*,\s*-?${PLAIN_NUMBER}\s*\)`;
const TERM = `(?:${DRAW}|${PLAIN_NUMBER})`;
const BINARY_OPERATOR = String.raw`(?:<=|>=|<>|[-+*/^<>=])`;
const DRAW_ARITHMETIC = new RegExp(String.raw`^\s*${TERM}(?:\s*${BINARY_OPERATOR}\s*${TERM})*\s*$`, "i");
const HAS_DRAW = new RegExp(DRAW, "i");
// A bracket around the call decides whether a function it answers is handed on, so a bracketed choice is left as written.
const BARE_CALL = /^[A-Z]/i;

/** Whether `decider` draws and reads nothing else, written as terms joined by binary operators: each term `RAND()`,
 *  `RANDBETWEEN(a,b)` of two plain numbers, or a plain number (digits, at most one point, no exponent), with at least one
 *  draw. Brackets, signs and every other spelling are refused. */
export function drawsOnlyNumbers(decider: string): boolean {
  return DRAW_ARITHMETIC.test(decider) && HAS_DRAW.test(decider);
}

/** A choice's name, its first argument and the rest. */
export interface DrawnChoice {
  name: string;
  decider: string;
  rest: string[];
}

/** The parts of `text` when it is such a choice: its name, its first argument and the rest; null for any other text. */
export function drawnChoiceParts(text: string): DrawnChoice | null {
  const call = BARE_CALL.test(text.trim()) ? adjacentCallParts(text) : null;
  const [decider, ...rest] = call?.args ?? [];
  if (call === null || !DECIDED_BY_FIRST.has(call.name) || decider === undefined || !drawsOnlyNumbers(decider)) return null;
  return { name: call.name, decider, rest };
}

const NUMBER_LITERAL = /^(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?$/i;
const TEXT_LITERAL = /^"(?:[^"]|"")*"$/;
const LOGICAL_LITERAL = /^(?:TRUE|FALSE)$/i;

/** Whether `arg` is an unsigned number, text or logical literal. */
export const isPlainLiteral = (arg: string): boolean => [NUMBER_LITERAL, TEXT_LITERAL, LOGICAL_LITERAL].some((literal) => literal.test(arg.trim()));

/** Whether a choice's answer `arg` is one it hands on as written, drawing and calling nothing: an unsigned number, text or
 *  logical literal, a reference or union of references, or a name `isFunctionName` accepts. Anything else is not. */
export function answersAsWritten(arg: string, isFunctionName: (name: string) => boolean): boolean {
  const written = arg.trim();
  return isPlainLiteral(written) || unionPieces(written) !== null || isFunctionName(written);
}
