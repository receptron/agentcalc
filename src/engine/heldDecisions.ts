/**
 * A choosing call whose deciding argument may answer anew when evaluated again (`IF(RAND()<0.5,A11,A1)`) is decided
 * once where it is read: the deciding value is held, as LET holds a value it binds, and written in its place, so the
 * call can be read ahead and answers the reference it chooses (`ISBLANK(IF(RAND()<2,A11,A1))` is TRUE).
 * Pure: evaluation, holding, and what the workbook knows of names, sheets and argument counts are injected.
 */

import { evaluatesAlike } from "./answersAlike";
import { handedDrawStarts } from "./drawnOperands";
import { parseFunctionArgs } from "./expressionText";
import { stripOuterParens } from "./outerParens";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { isSoleReference } from "./spillCandidate";
import { isLoneLiteral } from "./stringLiterals";
import { soleCell } from "./blankChoice";
import { MAX_BRACKET_DEPTH } from "./drawingFallback";
import { deepestBracket } from "./aggregateDrawnValues";
import { followsNameCharacter, NAME_SOURCE } from "./nameCharacters";
import { FUNCTION_NAME_SOURCE } from "./functionName";
import { isOnExcelGrid } from "./excelGrid";
import { runsOutsideFixedRowCells } from "./fixedRowColumn";
import { HELD_VALUE } from "./boundNames";
import { SAMPLERS } from "./streamSeedSlot";
import { splitSheetReference } from "./sheetReference";
import { writesUnion } from "./unionArguments";
import { withoutUnaryPlus } from "./unaryPlus";
import { withRangeChainsBoundedInEvaluatorForm } from "./evaluatorFormReading";
import { drawsScalarOnly, othersReadOnce, standsInReaderOnce } from "./decisionDrawnInPlace";
import type { FormulaValue } from "./types";

const PAIR = 2;

/** Whether a deciding call of `count` arguments may answer with the one at `place`, past its first. */
export const ANSWERS_AT: Readonly<Record<string, (place: number, count: number) => boolean>> = {
  IF: (place) => place <= PAIR,
  IFS: (place) => place % PAIR === 1,
  CHOOSE: () => true,
  SWITCH: (place, count) => place % PAIR === 0 || (place === count - 1 && count % PAIR === 0),
};

/** The calls that read their first argument and the rest only when needed: the deciding calls and the catchers. */
const CHOOSING = new Set([...Object.keys(ANSWERS_AT), "IFERROR", "IFNA"]);

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const LOGICAL = /^(?:TRUE|FALSE)$/i;

/** Whether `text` is a reference written on the grid (`A1`, `A1:B3`, `Sheet2!A1`): not a name that only looks like a
 *  cell past it (`XFE1`), which a LET may bind. */
export function isWrittenReference(text: string): boolean {
  const inner = stripOuterParens(text.trim()).trim();
  const cells = splitSheetReference(inner)?.ref ?? inner;
  return isSoleReference(inner) && cells.split(":").every(isOnExcelGrid);
}

const WHOLE_NUMBER = /^\d+$/;

/** Whether `text` is INDEX of a reference written on the grid at one or two positions written as whole numbers
 *  (`INDEX(A11,1)`): a call answering part of that reference, or its error, without reading anything that may answer anew. */
function isWrittenIndexReference(text: string): boolean {
  const call = wholeCall(text);
  if (call?.name !== "INDEX" || call.args.length < PAIR || call.args.length > PAIR + 1) return false;
  const [reference = "", ...positions] = call.args;
  return isWrittenReference(reference) && positions.every((position) => WHOLE_NUMBER.test(position.trim()));
}

/** Whether `text` is written as one value: a number, a text literal, a logical, or one cell. */
export function isWrittenScalar(text: string): boolean {
  const inner = stripOuterParens(text.trim()).trim();
  return NUMBER.test(inner) || isLoneLiteral(inner) || LOGICAL.test(inner) || soleCell(inner) !== null;
}

/** Whether `name` reads its first argument before answering and its others only when needed. */
export const isChoosingCall = (name: string): boolean => CHOOSING.has(name);

/** Whether a call's count is one its handler takes, beyond the registry's bounds: IFS in pairs. */
export const takesOwnCount = (name: string, count: number): boolean => name !== "IFS" || count % PAIR === 0;

const CALL_NAME = new RegExp(String.raw`^(${NAME_SOURCE})\(`, "u");

// A built-in's name is spelled in ASCII; a name in another script that merely upper-cases to one (`ıF`) is no call of it.
const BUILT_IN_SPELLING = new RegExp(`^${FUNCTION_NAME_SOURCE}$`, "i");

/** A call that is `text` whole, brackets around it aside, its name spelled as a built-in's: its name and arguments;
 *  or null. */
export function wholeCall(text: string): { name: string; args: string[] } | null {
  const call = stripOuterParens(text.trim()).trim();
  const match = CALL_NAME.exec(call);
  const open = match === null ? -1 : match[0].length - 1;
  if (match === null || !BUILT_IN_SPELLING.test(match[1] ?? "") || closingBracket(blankedLiterals(call), open) !== call.length - 1) return null;
  return { name: (match[1] ?? "").toUpperCase(), args: parseFunctionArgs(call.slice(open + 1, -1)) };
}

/** A deciding call's deciding argument, and the call written with a held value's text in its place. */
export interface DrawnDecision {
  readonly decider: string;
  readonly decidedBy: (held: string) => string;
}

/** What finding and reaching a decision needs to know of the workbook. */
export interface DecisionReader {
  readonly isBuiltIn: (name: string) => boolean;
  readonly mentionsMissingSheet: (text: string) => boolean;
  readonly takesArguments: (name: string, count: number) => boolean;
  readonly namesFunction: (text: string) => boolean;
  /** Whether the built-in `name` reads its argument at `place` only when it needs it. */
  readonly readsWhenNeeded: (name: string, place: number) => boolean;
  /** Whether `name` refuses before reading any argument (an Analysis ToolPak function scanning for a logical). */
  readonly refusesBeforeReading: (name: string) => boolean;
  /** Whether `text` hands a helper a function answering anew by name (`MAP(…,RANDBETWEEN)`). */
  readonly handsAnew: (text: string) => boolean;
  /** Whether `text` is IF or CHOOSE with a function among its choices, which LET binds unread. */
  readonly choosesCallables: (text: string) => boolean;
}

/** The deciding call `text` (IF, IFS, CHOOSE, SWITCH) as a decision to hold, or null. Held: a call taking its count of
 *  arguments, whose first argument may answer anew and holds no such decision (then those are held, in the order
 *  written, as the innermost draws), whose arguments other than answers answer alike, each a value written (a SWITCH
 *  case, a later IFS condition), whose answers all answer alike or each draw nothing when read again (`readsTheClock`;
 *  then `decisionSpans` keeps it only where `bindsAsHeld`), no answer of which is a function, and one answer of which
 *  is a reference written (`A1`, `A1:B3`, `Sheet2!A1`). Any other call is read as before. */
export function drawnDecision(text: string, reader: DecisionReader): DrawnDecision | null {
  const decision = decisionShaped(text, reader, true);
  return decision !== null && spansIn(decision.decider, reader, 0, false).length === 0 ? decision : null;
}

/** `text` as a decision to hold when its decider holds none itself (`drawnDecision`), or null. */
function decisionShaped(text: string, reader: DecisionReader, volatileAnswers: boolean): DrawnDecision | null {
  const call = wholeCall(text);
  const answersAt = call === null ? undefined : ANSWERS_AT[call.name];
  if (call === null || answersAt === undefined || !reader.takesArguments(call.name, call.args.length) || !takesOwnCount(call.name, call.args.length))
    return null;
  const [decider, ...rest] = call.args;
  const answers = rest.filter((_, at) => answersAt(at + 1, call.args.length));
  const others = rest.filter((_, at) => !answersAt(at + 1, call.args.length));
  if (!answers.some((answer) => isWrittenReference(answer) || isWrittenIndexReference(answer)) || !others.every(isWrittenScalar)) return null;
  const alike = (arg: string): boolean => evaluatesAlike(arg, reader.isBuiltIn) && !reader.handsAnew(arg);
  if (!(volatileAnswers ? others : rest).every(alike) || answers.some(reader.namesFunction)) return null;
  if (decider === undefined || (evaluatesAlike(decider, reader.isBuiltIn) && handedDrawStarts(decider).size === 0)) return null;
  // A held call may be probed and spread before it is read: an answer read more than once must not draw.
  if (!answers.every(alike) && !answers.every(readsTheClock)) return null;
  const deciderAt = text.indexOf(decider, text.indexOf("(", text.search(CALL_NAME_START)));
  return { decider, decidedBy: (held) => `${text.slice(0, deciderAt)}${held}${text.slice(deciderAt + decider.length)}` };
}

const CALL_NAME_START = /[^\s(]/;

/** Whether `answer` is left empty, a single value written, or NOW() or TODAY(): read again, it draws nothing. */
const readsTheClock = (answer: string): boolean => answer.trim() === "" || isGridValue(answer) || isClockCall(answer);

/** Whether `text` is written as one value, a cell on the grid (not a name spelled as one past it, `XFE1`). */
export const isGridValue = (text: string): boolean =>
  isWrittenScalar(text) && (soleCell(stripOuterParens(text.trim()).trim()) === null || isWrittenReference(text));

/** Whether `text` is NOW() or TODAY(). */
function isClockCall(text: string): boolean {
  const call = wholeCall(text);
  return call !== null && (call.name === "NOW" || call.name === "TODAY") && call.args.length === 0;
}

/** How a decision is held: its deciding argument's value, and the text standing for a value while it is held. */
export interface Holding {
  readonly evaluate: (text: string) => FormulaValue;
  /** The text standing for `value`, given the text it was evaluated from when that text decides alone. */
  readonly hold: (value: FormulaValue, written?: string) => string;
  /** The reference a decider picks without drawing (XLOOKUP finding its key), as LET binds it; null for any other. */
  readonly reference: (text: string) => string | null;
}

/** What stands for a decider while it is held: the reference it picks, read in turn as LET reads the one it binds, or
 *  its value. */
const heldDecider = (decider: string, holding: Holding): string => holding.reference(decider) ?? holding.hold(holding.evaluate(decider), decider);

/** A part of a formula, by position. */
export interface Span {
  readonly start: number;
  readonly end: number;
}

/** `formula` with each drawn decision in `spans` written with its deciding value held, and each direct draw with its
 *  value held, in order. */
export function withDecisionsHeld(formula: string, spans: readonly Span[], reader: DecisionReader, holding: Holding): string {
  const pieces: string[] = [];
  const from = spans.reduce((at, span) => {
    pieces.push(formula.slice(at, span.start), heldText(formula.slice(span.start, span.end), reader, holding));
    return span.end;
  }, 0);
  pieces.push(formula.slice(from));
  return pieces.join("");
}

/** What stands for the held span `text`: a decision with its decider held, a direct draw's value, or `text`. */
function heldText(text: string, reader: DecisionReader, holding: Holding): string {
  const decision = drawnDecision(text, reader);
  if (decision !== null) return decision.decidedBy(heldDecider(decision.decider, holding));
  return isDirectDraw(text, reader) ? holding.hold(holding.evaluate(text)) : text;
}

/** The drawn decisions in `formula`, in the order written: among its calls outside every call, and within the
 *  arguments a built-in function reads before it answers (a choosing call's first), unless the call fails before
 *  reading them (a count it does not take, a refusal ahead of all). None in a formula naming a sheet the workbook
 *  lacks, whose failure may come ahead of any draw, or nested past Excel's limit. With them, the direct draw the
 *  formula reads first (`leadingDraw`) when nothing else in it draws and it reads no value held ahead, so both are drawn in the order written, as LET
 *  binding them in that order. A choice an answer of which may answer anew is held only where nothing in the formula
 *  outside the held decisions and a held leading draw may answer anew, and bounding range chains and dropping a unary
 *  plus leave the text scanned as written (each fragment the evaluator reads again is scanned on its own). Decisions
 *  written after a draw none of them holds are left unheld where each may be drawn once in its place (`heldInWrittenOrder`). */
export function decisionSpans(formula: string, reader: DecisionReader): Span[] {
  return heldInWrittenOrder(formula, spansHeld(formula, reader), reader);
}

/** `spans` up to the first written after a draw none of them holds, where that one and every later one may be drawn in
 *  its place and every other argument is read once (decisionDrawnInPlace.ts): held, they would be drawn before that
 *  draw, where LET binds them after; unheld, each is drawn once. Otherwise all are held as before. */
function heldInWrittenOrder(formula: string, spans: readonly Span[], reader: DecisionReader): Span[] {
  const firstLate = spans.findIndex((span, at) => isLate(formula, span, spans.slice(0, at), reader));
  if (firstLate < 0) return [...spans];
  const moved = spans.slice(firstLate);
  const movesAll = moved.every((span) => isDrawnInPlace(formula, span, reader));
  const readOnce = othersReadOnce(
    blanked(formula, spans.slice(0, firstLate)),
    moved.map(({ start }) => start),
  );
  return movesAll && readOnce ? spans.slice(0, firstLate) : [...spans];
}

/** `formula` with each of `spans` written as `0` padded with spaces, so every place in it stays where it was. */
const blanked = (formula: string, spans: readonly Span[]): string =>
  spans.reduce((text, { start, end }) => `${text.slice(0, start)}0${" ".repeat(end - start - 1)}${text.slice(end)}`, formula);

/** Whether a draw that `held` does not hold is written in `formula` before `span`. */
const isLate = (formula: string, span: Span, held: readonly Span[], reader: DecisionReader): boolean =>
  !drawsNothing(masked(formula.slice(0, span.start), held), reader);

/** Whether the decision at `span` is a whole argument of a reader calculating it once, decided by a draw of one value. */
const isDrawnInPlace = (formula: string, { start, end }: Span, reader: DecisionReader): boolean => {
  const decider = drawnDecision(formula.slice(start, end), reader)?.decider;
  return decider !== undefined && drawsScalarOnly(decider) && standsInReaderOnce(formula, start, end);
};

function spansHeld(formula: string, reader: DecisionReader): Span[] {
  if (vetoesDecisions(formula, reader)) return [];
  const loose = spansIn(formula, reader, 0, true);
  const held = withLeadingDraw(formula, loose, reader);
  if (loose.every(({ start, end }) => decisionShaped(formula.slice(start, end), reader, false) !== null)) return held;
  const strict = spansIn(formula, reader, 0, false);
  // A choice with an answer that may answer anew was not held before: it adds to the holds only where it displaces
  // none and nothing else in the formula may answer anew (a draw, a clock or a sampler named). The evaluator bounds
  // range chains and drops a unary plus before LET binds, which may bare a union or decision the held decider hides.
  const rest = masked(formula, held);
  const alone = drawsNothing(rest, reader) && !namesSampler(rest) && rewrittenAlike(formula);
  return keepsEvery(loose, strict) && alone && loose.every(bindsAsHeld(formula, reader)) ? held : withLeadingDraw(formula, strict, reader);
}

/** Whether the decision at a span of `formula` is read as LET binds it: LET probes a decider writing a union and reads it
 *  again, and binds one choosing a function unread. */
const bindsAsHeld =
  (formula: string, reader: DecisionReader) =>
  ({ start, end }: Span): boolean => {
    const decider = decisionShaped(formula.slice(start, end), reader, true)?.decider;
    return decider === undefined || !(writesUnion(decider) || reader.choosesCallables(decider));
  };

/** Whether the evaluator's rewrites ahead of a LET binding (range chains bounded, a unary plus dropped) leave
 *  `formula` as written. */
const rewrittenAlike = (formula: string): boolean => withoutUnaryPlus(withRangeChainsBoundedInEvaluatorForm(formula)) === formula;

/** Whether `spans` holds each of `kept`. */
const keepsEvery = (spans: readonly Span[], kept: readonly Span[]): boolean =>
  kept.every((one) => spans.some((span) => span.start === one.start && span.end === one.end));

/** `decisions` with the direct draw `formula` reads first ahead of them, where it may be held (`leadingDraw`). */
function withLeadingDraw(formula: string, decisions: Span[], reader: DecisionReader): Span[] {
  const lead = decisions.length === 0 || !mayLead(formula) ? null : leadingDraw(formula, reader);
  if (lead === null || lead.end > (decisions[0]?.start ?? 0) || !drawsNothing(masked(formula, [lead, ...decisions]), reader)) return decisions;
  return [lead, ...decisions];
}

/** Whether a leading draw may be held in `formula`: it reads no value an earlier pass held, which may have drawn first;
 *  names no sampler, which a helper handed it or a later LET name hides from `drawsNothing`; and groups no list in
 *  brackets, a union whose areas (computed ones too) spread as arguments may take a call past the count it takes,
 *  failing before it reads its first. */
function mayLead(formula: string): boolean {
  const blanked = blankedLiterals(formula);
  return !blanked.toUpperCase().includes(`${HELD_VALUE}(`) && !namesSamplerIn(blanked) && !groupsList(blanked);
}

/** `formula` with each of `spans` (in order, apart) written as 0. */
function masked(formula: string, spans: readonly Span[]): string {
  const pieces: string[] = [];
  const from = spans.reduce((at, { start, end }) => {
    pieces.push(formula.slice(at, start), "0");
    return end;
  }, 0);
  pieces.push(formula.slice(from));
  return pieces.join("");
}

/** Whether `text` takes no draw: built-in calls answering alike, none handed by name. */
const drawsNothing = (text: string, reader: DecisionReader): boolean =>
  evaluatesAlike(text, reader.isBuiltIn) && !reader.handsAnew(text) && handedDrawStarts(text).size === 0;

const NAMES_SAMPLER = new RegExp(String.raw`(?<![\w.])(?:${[...SAMPLERS.keys()].map((name) => name.replace(".", String.raw`\.`)).join("|")})(?![\w.])`, "gi");

/** Whether `text` names a sampler anywhere outside quoted text, called or not (a helper handed it, a LET name hiding it). */
export const namesSampler = (text: string): boolean => namesSamplerIn(blankedLiterals(text));

/** Whether literal-blanked `blanked` names a sampler, a fixed-row cell spelled as one (`LHS$1`) being a reference. */
const namesSamplerIn = (blanked: string): boolean => runsOutsideFixedRowCells(NAMES_SAMPLER, blanked).length > 0;

const OPEN = /\(/g;

/** Whether `blanked` (literals blanked) has a bracket that is no call's holding a comma outside its inner brackets and
 *  arrays. */
const groupsList = (blanked: string): boolean =>
  Array.from(blanked.matchAll(OPEN), (match) => match.index).some((open) => !followsNameCharacter(blanked, open) && holdsComma(blanked, open));

/** Whether the bracket opened at `open` holds a comma at its own depth. */
function holdsComma(blanked: string, open: number): boolean {
  const close = closingBracket(blanked, open);
  const depth = { value: 0 };
  return [...blanked.slice(open + 1, close < 0 ? blanked.length : close)].some((char) => {
    if ("({".includes(char)) depth.value += 1;
    if (")}".includes(char)) depth.value -= 1;
    return char === "," && depth.value === 0;
  });
}

const DIRECT_DRAWS = new Set(["RAND", "RANDBETWEEN", "RANDARRAY"]);

/** Calls that read their first argument first, as a value, whatever the others hold. */
const LEADING_READERS = new Set(["SUM", "PRODUCT", "MAX", "MIN", "AVERAGE", "ABS"]);

const LEADING_MARKS = /[\s(+-]*/y;

/** Whether `text` is a call of RAND, RANDBETWEEN or RANDARRAY whose arguments draw nothing, its value bound as LET
 *  binds a draw. */
export function isDirectDraw(text: string, reader: DecisionReader): boolean {
  const call = wholeCall(text);
  return call !== null && DIRECT_DRAWS.has(call.name) && reader.takesArguments(call.name, call.args.length) && drawsNothing(call.args.join(","), reader);
}

/** The direct draw `formula` reads before anything else, signs and brackets aside: one written there, or the whole
 *  first argument of a call in LEADING_READERS written there (`readFirst`); null for any other formula. */
function leadingDraw(formula: string, reader: DecisionReader): Span | null {
  LEADING_MARKS.lastIndex = 0;
  LEADING_MARKS.exec(formula);
  const first = topLevelCalls(formula).find(({ start }) => start === LEADING_MARKS.lastIndex);
  return first === undefined ? null : readFirst(formula.slice(first.start, first.end), reader, first.start);
}

/** The direct draw the call `text`, at `offset`, is or reads first as its whole first argument (an argument written as
 *  an expression keeps the aggregate's reading of a scalar), through calls in LEADING_READERS; or null. */
function readFirst(text: string, reader: DecisionReader, offset: number): Span | null {
  if (isDirectDraw(text, reader)) return { start: offset, end: offset + text.length };
  const call = wholeCall(text);
  const lead = call?.args[0];
  if (call === null || lead === undefined || !LEADING_READERS.has(call.name) || !reader.takesArguments(call.name, call.args.length)) return null;
  const inner = stripOuterParens(lead.trim()).trim();
  return wholeCall(inner) === null ? null : readFirst(inner, reader, offset + text.indexOf(inner, text.indexOf("(")));
}

const OPEN_BRACKET = /\(/g;

/** Whether `formula` holds no decision, nor does anything it evaluates: it may name a sheet the workbook lacks, or is
 *  nested past Excel's limit, where the scan would grow with the depth. */
export const vetoesDecisions = (formula: string, reader: DecisionReader): boolean =>
  reader.mentionsMissingSheet(formula) ||
  ((formula.match(OPEN_BRACKET)?.length ?? 0) > MAX_BRACKET_DEPTH && deepestBracket(blankedLiterals(formula)) > MAX_BRACKET_DEPTH);

/** The decisions in `formula` at `offset`; with `volatileAnswers`, also choices an answer of which may answer anew. */
function spansIn(formula: string, reader: DecisionReader, offset: number, volatileAnswers: boolean): Span[] {
  return topLevelCalls(formula).flatMap(({ start, end }) => {
    const text = formula.slice(start, end);
    const at = { start: offset + start, end: offset + end };
    const inner = readArguments(text, reader).flatMap((arg) => spansIn(arg.text, reader, at.start + arg.start, volatileAnswers));
    return inner.length > 0 || decisionShaped(text, reader, volatileAnswers) === null ? inner : [at];
  });
}

/** Whether the call `name` reads its argument at `place` before it answers. */
const readsBeforeAnswering = (reader: DecisionReader, name: string, place: number): boolean =>
  (place === 0 && isChoosingCall(name)) || !reader.readsWhenNeeded(name, place);

/** The arguments the call `text` reads before it answers, by position in `text`; none for a call that is not a
 *  built-in function or fails before reading them. */
function readArguments(text: string, reader: DecisionReader): { text: string; start: number }[] {
  const call = wholeCall(text);
  if (call === null || !reader.isBuiltIn(call.name) || reader.refusesBeforeReading(call.name)) return [];
  if (!reader.takesArguments(call.name, call.args.length) || !takesOwnCount(call.name, call.args.length)) return [];
  const read = (place: number): boolean => readsBeforeAnswering(reader, call.name, place);
  const spans: { text: string; start: number }[] = [];
  call.args.reduce((from, arg, place) => {
    const start = text.indexOf(arg, from);
    if (read(place)) spans.push({ text: arg, start });
    return start + arg.length;
  }, text.indexOf("("));
  return spans;
}

// Excel takes no space between a function's name and its bracket: `IF (` is no call.
const CALL_START = new RegExp(String.raw`${NAME_SOURCE}\(`, "uy");
const REFERENCE_MARK = /[!$]/;
const BEFORE_CALL = /[\s(]/;
const AFTER_CALL = /[\s)]/;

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
  if (state.arrays !== 0 || followsNameCharacter(blanked, state.at) || REFERENCE_MARK.test(blanked[state.at - 1] ?? "")) return null;
  CALL_START.lastIndex = state.at;
  const match = CALL_START.exec(blanked);
  if (match === null) return null;
  const close = closingBracket(blanked, state.at + match[0].length - 1);
  state.open = close < 0;
  return close < 0 ? null : { start: state.at, end: close + 1 };
}

/** The first character from `at` on, stepping by `step`, that `skipped` does not match; "" past either end. */
function firstSignificant(text: string, at: number, step: number, skipped: RegExp): string {
  const cursor = { at };
  while (skipped.test(text[cursor.at] ?? "")) cursor.at += step;
  return text[cursor.at] ?? "";
}

/** Whether a range operator stands next to the call, spaces and brackets aside. */
const besideRange = (blanked: string, { start, end }: Span): boolean =>
  firstSignificant(blanked, start - 1, -1, BEFORE_CALL) === ":" || firstSignificant(blanked, end, 1, AFTER_CALL) === ":";
