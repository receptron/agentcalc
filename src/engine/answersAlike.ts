/**
 * Whether a formula's text answers alike each time it is evaluated, so that it may be evaluated ahead
 * of the call holding it.
 */

import { blankedLiterals } from "./percentOperator";
import { writesOccurrenceAt } from "./heldOccurrences";
import { followsNameCharacter, NAME_CHARACTERS } from "./nameCharacters";
import { refusedCoverage, SAMPLERS, samplesUnseeded, scanBrackets, type BracketScan } from "./streamSeedSlot";
import { functionRegistry, handedArguments } from "./registry";
import { takesArgumentCount } from "./functionArity";
import { emptyArgumentsAsRead, refusedEmptyArgument } from "./emptyArgumentRefusal";
import { bindingScopes, type BindingScope } from "./bindingScopes";
import { enclosingCalls, spokenTokens, type EnclosingCall } from "./tokenCallees";
import { type FormulaToken } from "./formulaTokens";

// Each answers anew every time it is evaluated (a draw, the clock), so a call holding one is never
// evaluated ahead of the call itself: RAND's draws are counted per formula, and an extra one shifts them.
const ANSWERS_ANEW = new Set(["RAND", "RANDBETWEEN", "RANDARRAY", "NOW", "TODAY"]);
const NAME_RUN = new RegExp(`[${NAME_CHARACTERS}]+`, "gu");
const NAME_START = /[\p{L}_]/u;
const OPENS_CALL = /\s*\(/y;

/** The names called in literal-blanked text: each run of name characters followed by `(`, from its first letter or `_`.
 *  Each run is read once, so a long name followed by no `(` costs no more than its length. */
export const calledNames = (blanked: string): string[] => calledNamesAt(blanked).map(({ name }) => name);

/** `calledNames`, each with the offset it starts at. */
export function calledNamesAt(blanked: string): { name: string; start: number }[] {
  return Array.from(blanked.matchAll(NAME_RUN)).flatMap((run) => {
    OPENS_CALL.lastIndex = (run.index ?? 0) + run[0].length;
    const start = run[0].search(NAME_START);
    return start !== -1 && OPENS_CALL.test(blanked) ? [{ name: run[0].slice(start), start: (run.index ?? 0) + start }] : [];
  });
}

/** Whether the function `name` answers anew each time it is called: a draw or the clock. */
export const answersAnew = (name: string): boolean => ANSWERS_ANEW.has(name.toUpperCase());

// What the sampler checks read of the text last asked about, so a walk over one text's calls computes it once.
const lastText: { blanked: string; facts: SamplerFacts | undefined } = { blanked: "", facts: undefined };

interface SamplerFacts {
  scan: BracketScan;
  /** For each sampler name a LET or LAMBDA in the text binds, how many such calls surround each position. */
  bound: ReadonlyMap<string, readonly number[]>;
  /** How many calls surround each position in arguments the evaluator leaves unread. */
  refused: readonly number[];
}

// Placeholder argument texts: the count rules read only whether each argument is written empty.
const [EMPTY_ARGUMENT, WRITTEN_ARGUMENT] = ["", "x"];

/** The first argument of a built-in call the evaluator leaves unread, as `passesCountCheck` reads the registry's bounds
 *  (built-ins only, so a workbook's functions cannot change it): 0 for a refused count, the refused empty place, or none. */
function unreadFrom(name: string, writtenEmpty: readonly boolean[]): number | undefined {
  const upper = name.toUpperCase();
  const definition = functionRegistry.isBuiltIn(upper) ? functionRegistry.get(upper) : undefined;
  if (definition === undefined) return undefined;
  const args = writtenEmpty.map((empty) => (empty ? EMPTY_ARGUMENT : WRITTEN_ARGUMENT));
  const refusedEmpty = refusedEmptyArgument(upper, args, definition.minArgs ?? 0);
  if (refusedEmpty !== undefined) return refusedEmpty;
  return takesArgumentCount(definition, handedArguments(emptyArgumentsAsRead(upper, args), definition).length) ? undefined : 0;
}

/** For each sampler name `scopes` bind, how many of those scopes surround each position of a text `length` long. */
function boundCoverage(scopes: readonly BindingScope[], length: number): Map<string, number[]> {
  const coverage = new Map<string, number[]>();
  scopes.forEach(({ names, open, close }) =>
    Array.from(SAMPLERS.keys())
      .filter((name) => names.has(name))
      .forEach((name) => {
        const steps = coverage.get(name) ?? new Array<number>(length + 1).fill(0);
        steps[open + 1] = (steps[open + 1] ?? 0) + 1;
        steps[close] = (steps[close] ?? 0) - 1;
        coverage.set(name, steps);
      }),
  );
  coverage.forEach((steps) => steps.reduce((total, step, at) => (steps[at] = total + step), 0));
  return coverage;
}

function factsOf(blanked: string): SamplerFacts {
  if (lastText.blanked !== blanked || lastText.facts === undefined) {
    const scan = scanBrackets(blanked);
    const refused = refusedCoverage(blanked, scan, wholeCalledNames(blanked), unreadFrom);
    const facts = { scan, bound: boundCoverage(bindingScopes(blanked), blanked.length), refused };
    Object.assign(lastText, { blanked, facts });
  }
  return lastText.facts ?? { scan: scanBrackets(blanked), bound: new Map(), refused: [] };
}

/** Whether position `at` of literal-blanked text stands in an argument the evaluator leaves unread (a call refused for
 *  its argument count). */
export const standsUnread = (blanked: string, at: number): boolean => (factsOf(blanked).refused[at] ?? 0) > 0;

/** `calledNamesAt`, less any run on from a name character, digit or dot, which the evaluator never calls. */
const wholeCalledNames = (blanked: string): { name: string; start: number }[] =>
  calledNamesAt(blanked).filter(({ start }) => !followsNameCharacter(blanked, start));

/** Whether the name written at `start` in literal-blanked text answers anew: `answersAnew`, or a sampler (SAMPLE,
 *  RANDOM.DRAW, LHS) the evaluator dispatches there (a whole name, its `(` right after it, in no call refused for its
 *  argument count), bound by no LET or LAMBDA call around it in this text, whose seed is left out, so it draws it from the stream;
 *  or a reference held unread. */
export function callAnswersAnew(blanked: string, name: string, start: number): boolean {
  // A reference held unread (heldOccurrences.ts) may draw when it is read.
  if (answersAnew(name) || writesOccurrenceAt(blanked, start)) return true;
  const open = start + name.length;
  const upper = name.toUpperCase();
  if (blanked[open] !== "(" || !SAMPLERS.has(upper) || followsNameCharacter(blanked, start)) return false;
  const facts = factsOf(blanked);
  const inRefusedCall = (facts.refused[start] ?? 0) > 0;
  return samplesUnseeded(upper, blanked, open, facts.scan, unreadFrom) && !inRefusedCall && (facts.bound.get(upper)?.[start] ?? 0) === 0;
}

/** Whether `text` answers alike each time it is evaluated: it calls only built-in functions that do
 *  not answer anew, and hands none of those that do on as a value in the placements `namesDrawAsValue` reads. */
export function evaluatesAlike(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const blanked = blankedLiterals(text);
  if (namesDrawAsValue(text, blanked)) return false;
  return calledNamesAt(blanked).every(({ name, start }) => isBuiltIn(name.toUpperCase()) && !callAnswersAnew(blanked, name, start));
}

// After a name, what makes it no value: its call's `(`, or the `!` of a sheet it names.
const ENDS_VALUE_NAME = /\s*[(!]/y;

// A function's name as the evaluator calls one: ASCII, so case folding past it (`ſAMPLE`) names no sampler.
const CALLABLE_SPELLING = /^[A-Za-z_][A-Za-z0-9_.]*$/;

/** Whether `name` is spelled as a function that draws or reads the clock when called. */
const drawsWhenCalled = (name: string): boolean => CALLABLE_SPELLING.test(name) && (answersAnew(name) || SAMPLERS.has(name.toUpperCase()));

/** Whether literal-blanked text writes a drawing name anywhere other than as its call or a sheet's name. */
function writesDrawingName(blanked: string): boolean {
  return Array.from(blanked.matchAll(NAME_RUN)).some((run) => {
    const at = run.index ?? 0;
    ENDS_VALUE_NAME.lastIndex = at + run[0].length;
    return drawsWhenCalled(run[0]) && blanked[at - 1] !== "!" && !ENDS_VALUE_NAME.test(blanked);
  });
}

/** Whether `text` hands on a function that draws or reads the clock as a value something may call, in one of two
 *  placements: the whole value a LET binds (`LET(f,RAND,f())`), or a name alone in brackets (`(RANDBETWEEN)`, an
 *  invocation's `(RAND)` too). Every other placement, a helper's bare callback included, reads as before. A text writing
 *  a structured reference is read whole instead: any drawing name not called counts, as its brackets and escapes may
 *  hide where a name stands (a refused text is read as a draw is, never ahead). */
function namesDrawAsValue(text: string, blanked: string): boolean {
  if (blanked.includes("[")) return writesDrawingName(text);
  if (!writesDrawingName(blanked)) return false;
  const tokens = spokenTokens(text);
  const callees = enclosingCalls(tokens);
  return tokens.some((token, at) => token.kind === "word" && drawsWhenCalled(token.text) && handsOnValue(tokens, at, callees[at]));
}

/** Whether the word at `at` is a LET binding's whole value or stands alone in brackets no function name opens. */
function handsOnValue(tokens: readonly FormulaToken[], at: number, enclosing: EnclosingCall | undefined): boolean {
  const [before, after] = [tokens[at - 1]?.text, tokens[at + 1]?.text];
  const grouped = before === "(" && tokens[at - 2]?.kind !== "word" && after === ")";
  const boundByLet = enclosing?.callee === "LET" && enclosing.place % 2 === 1 && before === "," && after === ",";
  return grouped || boundByLet;
}
