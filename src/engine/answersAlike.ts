/**
 * Whether a formula's text answers alike each time it is evaluated, so that it may be evaluated ahead
 * of the call holding it.
 */

import { blankedLiterals } from "./percentOperator";
import { followsNameCharacter, NAME_CHARACTERS } from "./nameCharacters";
import { refusedCoverage, SAMPLERS, samplesUnseeded, scanBrackets, type BracketScan } from "./streamSeedSlot";
import { functionRegistry, handedArguments } from "./registry";
import { takesArgumentCount } from "./functionArity";
import { emptyArgumentsAsRead, refusedEmptyArgument } from "./emptyArgumentRefusal";
import { bindingScopes, type BindingScope } from "./bindingScopes";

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
  /** How many calls the evaluator refuses for their argument count surround each position. */
  refused: readonly number[];
}

// Placeholder argument texts: the count rules read only whether each argument is written empty.
const [EMPTY_ARGUMENT, WRITTEN_ARGUMENT] = ["", "x"];

/** Whether the evaluator refuses a known built-in call for its argument count, as `passesCountCheck` reads it. */
function refusesCount(name: string, writtenEmpty: readonly boolean[]): boolean {
  const upper = name.toUpperCase();
  const definition = functionRegistry.get(upper);
  if (definition === undefined) return false;
  const args = writtenEmpty.map((empty) => (empty ? EMPTY_ARGUMENT : WRITTEN_ARGUMENT));
  if (refusedEmptyArgument(upper, args, definition.minArgs ?? 0) !== undefined) return true;
  return !takesArgumentCount(definition, handedArguments(emptyArgumentsAsRead(upper, args), definition).length);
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
    const refused = refusedCoverage(blanked, scan, calledNamesAt(blanked), refusesCount);
    const facts = { scan, bound: boundCoverage(bindingScopes(blanked), blanked.length), refused };
    Object.assign(lastText, { blanked, facts });
  }
  return lastText.facts ?? { scan: scanBrackets(blanked), bound: new Map(), refused: [] };
}

/** Whether the name written at `start` in literal-blanked text answers anew: `answersAnew`, or a sampler (SAMPLE,
 *  RANDOM.DRAW, LHS) the evaluator dispatches there (a whole name, its `(` right after it, in no call refused for its
 *  argument count), bound by no LET or LAMBDA call around it in this text, whose seed is left out, so it draws it from the stream. */
export function callAnswersAnew(blanked: string, name: string, start: number): boolean {
  if (answersAnew(name)) return true;
  const open = start + name.length;
  const upper = name.toUpperCase();
  if (blanked[open] !== "(" || !SAMPLERS.has(upper) || followsNameCharacter(blanked, start)) return false;
  const facts = factsOf(blanked);
  const inRefusedCall = (facts.refused[start] ?? 0) > 0;
  return samplesUnseeded(upper, blanked, open, facts.scan) && !inRefusedCall && (facts.bound.get(upper)?.[start] ?? 0) === 0;
}

/** Whether `text` answers alike each time it is evaluated: it calls only built-in functions that do
 *  not answer anew. */
export function evaluatesAlike(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const blanked = blankedLiterals(text);
  return calledNamesAt(blanked).every(({ name, start }) => isBuiltIn(name.toUpperCase()) && !callAnswersAnew(blanked, name, start));
}
