/**
 * A drawn table: a text that calls a drawing function and can answer no reference (`answersNoReference`: no cell,
 * range, sheet or defined name is written in it, nor INDIRECT, LET or LAMBDA), hands no function by name, writes no
 * error and calls no reference function or catcher (each read ahead in a way of its own), nor a seeded sampler. Its whole value, calculated
 * once, is all a reader can take from it. Pure: the caller says which names are built-ins.
 */
import { answersNoReference } from "./drawnChoiceText";
import { callAnswersAnew, calledNames, calledNamesAt } from "./answersAlike";
import { isBareName, writtenNames } from "./calledText";
import { isLogicalName } from "./boundNames";
import { callsDrawing, drawsRandomly } from "./rangeErrorReads";
import { blankedLiterals } from "./percentOperator";

// OFFSET, INDIRECT and TRIMRANGE are resolved ahead of their call, ANCHORARRAY reads a reference; a catcher is probed.
const REFUSED_CALLS = new Set(["OFFSET", "INDIRECT", "TRIMRANGE", "ANCHORARRAY", "IFERROR", "IFNA"]);
// These draw from the cell's stream unseeded; a seeded one is a table decided ahead.
const SAMPLING_CALLS = new Set(["SAMPLE", "LHS", "RANDOM.DRAW"]);

const callsAnyOf = (blanked: string, names: ReadonlySet<string>): boolean => calledNames(blanked).some((name) => names.has(name.toUpperCase()));

/** Whether `text` writes a bare name other than a logical: a function handed by name, which a choice may pass on. */
const handsAName = (blanked: string): boolean => writtenNames(blanked).some((written) => isBareName(written) && !isLogicalName(written.name));

/** For each sampler called in literal-blanked text, whether it draws from the stream where it is written (`callAnswersAnew`). */
const samplerDraws = (blanked: string): boolean[] =>
  calledNamesAt(blanked)
    .filter(({ name }) => SAMPLING_CALLS.has(name.toUpperCase()))
    .map(({ name, start }) => callAnswersAnew(blanked, name, start));

/** Whether `text` is a drawn table: a sampler in it is permitted only where it draws from the stream unseeded. */
export function isDrawnTable(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const blanked = blankedLiterals(text);
  if (blanked.includes("#") || handsAName(blanked) || callsAnyOf(blanked, REFUSED_CALLS)) return false;
  const samplers = samplerDraws(blanked);
  if (samplers.includes(false)) return false;
  return (callsDrawing(text) || samplers.length > 0) && answersNoReference(text, isBuiltIn);
}

const handsAnyOf = (blanked: string, names: ReadonlySet<string>): boolean =>
  writtenNames(blanked).some((written) => isBareName(written) && names.has(written.name.toUpperCase()));

/** Whether `text` draws, or calls or hands over a sampling function, seeded or not. */
export function drawsOrSamples(text: string): boolean {
  const blanked = blankedLiterals(text);
  return drawsRandomly(text) || callsAnyOf(blanked, SAMPLING_CALLS) || handsAnyOf(blanked, SAMPLING_CALLS);
}
