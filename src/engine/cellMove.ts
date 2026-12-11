/**
 * Where a reference lands when a block of cells is cut and pasted, as Excel's Cut and Paste and Google Sheets'
 * CutPasteRequest move it: a reference whose cells all lie in the moved block follows them, `$` or not; one whose
 * cells all lie where the block is pasted, and not in the block itself, reads cells the paste overwrote, and becomes
 * `#REF!`; any other reference keeps its address. Rows and columns are 1-based, as references write them. Pure.
 */

/** A rectangle of cells on one sheet, 1-based and inclusive. */
export interface MoveArea {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

/** A block of `sheet` moved to `toSheet`, `rows` down and `cols` right (negative for up and left). */
export interface CellMove {
  sheet: string;
  area: MoveArea;
  toSheet: string;
  rows: number;
  cols: number;
}

/** What a move does to a reference reading `area` of `sheet`: moves it, makes it `#REF!`, or leaves it (null). */
export type MovedReference = { kind: "moved"; sheet: string; area: MoveArea } | { kind: "gone" } | null;

const within = (inner: MoveArea, outer: MoveArea): boolean =>
  outer.top <= inner.top && inner.bottom <= outer.bottom && outer.left <= inner.left && inner.right <= outer.right;

/** Where the moved block is pasted. */
export const pastedArea = (move: CellMove): MoveArea => ({
  top: move.area.top + move.rows,
  left: move.area.left + move.cols,
  bottom: move.area.bottom + move.rows,
  right: move.area.right + move.cols,
});

/** The move's effect on a reference to `area` of `sheet` (names compared as the caller resolved them). */
export function movedReference(sheet: string, area: MoveArea, move: CellMove): MovedReference {
  if (sheet === move.sheet && within(area, move.area)) {
    const moved = { top: area.top + move.rows, left: area.left + move.cols, bottom: area.bottom + move.rows, right: area.right + move.cols };
    return { kind: "moved", sheet: move.toSheet, area: moved };
  }
  return sheet === move.toSheet && within(area, pastedArea(move)) ? { kind: "gone" } : null;
}
