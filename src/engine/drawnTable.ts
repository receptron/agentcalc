/**
 * A drawn table: a text that calls a drawing function and can answer no reference (`answersNoReference`: no cell,
 * range, sheet or defined name is written in it, nor INDIRECT, LET or LAMBDA), hands no draw to a helper by name and
 * writes no error (a reference call rewritten ahead leaves its error in its place). Its whole value, calculated once,
 * is all a reader can take from it. Pure: the caller says which names are built-ins.
 */
import { answersNoReference } from "./drawnChoiceText";
import { callsDrawing, handsDrawByName } from "./rangeErrorReads";
import { blankedLiterals } from "./percentOperator";

/** Whether `text` is a drawn table. */
export const isDrawnTable = (text: string, isBuiltIn: (name: string) => boolean): boolean =>
  callsDrawing(text) && !handsDrawByName(text) && !blankedLiterals(text).includes("#") && answersNoReference(text, isBuiltIn);
