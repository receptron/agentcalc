// What the OLS.INFLUENCE and OLS.PREDICT suites share: the issue's sample, a spilled row read as numbers, and
// generated rows of y linear in x plus noise.

import type { CellValue } from "../../src/engine/types.ts";
import type { Random } from "./seededRandom.ts";

/** The issue's sample: y beside one x column. */
export const SAMPLE = [1, 3, 4, 6, 8, 9, 11, 12].map((x, index) => [[2, 5, 4, 9, 7, 12, 10, 15][index] ?? 0, x]);

export const numbers = (row: CellValue[] | undefined): number[] => (row ?? []).map((cell) => (typeof cell === "number" ? cell : Number.NaN));

/** n rows of y and `width` x columns, y linear in x plus noise. */
export function noisyLinearRows(random: Random, n: number, width: number): number[][] {
  return Array.from({ length: n }, () => {
    const xs = Array.from({ length: width }, () => Math.round((random() * 60 - 20) * 10) / 10);
    return [xs.reduce((sum, x, index) => sum + x * (index + 1), 3) + (random() - 0.5) * 8, ...xs];
  });
}
