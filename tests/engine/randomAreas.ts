// Random small sheets named D and random areas inside them, for the generated tests of functions that read
// a reference's cells (ISFORMULA, FORMULATEXT, PHONETIC).

import { indexToColumn } from "../../src/engine/parser.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { pick, type Random } from "./seededRandom.ts";

const GRID = 4;

/** Sheet D, GRID cells square, each cell one of `contents`. */
export const randomSheet = (random: Random, contents: readonly (string | number | boolean)[]): SheetData => ({
  name: "D",
  data: Array.from({ length: GRID }, () => Array.from({ length: GRID }, () => ({ v: pick(random, contents) }))),
});

/** A random area inside sheet D: its top-left place (0-based) and its size. */
export const someArea = (random: Random): { top: number; left: number; rows: number; cols: number } => {
  const top = Math.floor(random() * GRID);
  const left = Math.floor(random() * GRID);
  return { top, left, rows: 1 + Math.floor(random() * (GRID - top)), cols: 1 + Math.floor(random() * (GRID - left)) };
};

/** The A1 address of a 0-based place. */
export const cellAddress = (row: number, col: number): string => `${indexToColumn(col)}${row + 1}`;
