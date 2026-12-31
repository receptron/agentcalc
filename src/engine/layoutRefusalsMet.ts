/**
 * The refusals made for a value's size (layoutRefusal.ts), counted as they are made: the cap's #NUM! cannot be told
 * apart from a #NUM! a calculation answers once it is a value, so a reader that must tell them apart asks whether its
 * read met one. Each is counted at the depth of cell formulas under evaluation (drawingOffsetBase.ts), so a cell another
 * formula calculates on first read keeps its refusals: they are its own answer, not the reader's.
 */
import { cellFormulaDepth } from "./drawingOffsetBase";

// The refusals made at each depth of cell formulas, outermost first; only ever counted up.
const madeAtDepth: number[] = [];

/** Counts one value refused for its size, at the cell formula being evaluated. */
export const noteLayoutRefusal = (): void => {
  const depth = cellFormulaDepth();
  madeAtDepth[depth] = (madeAtDepth[depth] ?? 0) + 1;
};

/** How many refusals the cell formula being evaluated has made, its reads of other cells' formulas apart. */
export const layoutRefusalsHere = (): number => madeAtDepth[cellFormulaDepth()] ?? 0;
