/**
 * A drawn table: a text that calls a drawing function and can answer no reference (`answersNoReference`: no cell,
 * range, sheet or defined name is written in it, nor INDIRECT, LET or LAMBDA), hands no draw to a helper by name,
 * writes no error and calls no reference function or catcher (each read ahead in a way of its own). Its whole value,
 * calculated once, is all a reader can take from it. Pure: the caller says which names are built-ins.
 */
import { answersNoReference } from "./drawnChoiceText";
import { calledNames } from "./answersAlike";
import { callsDrawing, handsDrawByName } from "./rangeErrorReads";
import { blankedLiterals } from "./percentOperator";

// OFFSET, INDIRECT and TRIMRANGE are resolved ahead of their call, ANCHORARRAY reads a reference; a catcher is probed.
const REFUSED_CALLS = new Set(["OFFSET", "INDIRECT", "TRIMRANGE", "ANCHORARRAY", "IFERROR", "IFNA"]);

/** Whether `text` is a drawn table. */
export function isDrawnTable(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const blanked = blankedLiterals(text);
  if (blanked.includes("#") || calledNames(blanked).some((name) => REFUSED_CALLS.has(name.toUpperCase()))) return false;
  return callsDrawing(text) && !handsDrawByName(text) && answersNoReference(text, isBuiltIn);
}
