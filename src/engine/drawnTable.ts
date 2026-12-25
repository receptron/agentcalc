/**
 * A drawn table: a text that draws and can answer no reference (`answersNoReference`: no cell, range, sheet or defined
 * name is written in it, nor INDIRECT, LET or LAMBDA), so its whole value, calculated once, is all a reader can take
 * from it. Pure: the caller says which names are built-ins.
 */
import { answersNoReference } from "./drawnChoiceText";
import { drawsRandomly } from "./rangeErrorReads";

/** Whether `text` is a drawn table. */
export const isDrawnTable = (text: string, isBuiltIn: (name: string) => boolean): boolean => drawsRandomly(text) && answersNoReference(text, isBuiltIn);
