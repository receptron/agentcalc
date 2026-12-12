/**
 * The price of a vanilla option on QuantLib's Cox-Ross-Rubinstein tree, as BinomialVanillaEngine(process,
 * "crr", steps) computes it: log-price jumps of ±σ√dt from the spot, the up probability 1/2 + (r − q − σ²/2)·dt
 * / (2σ√dt), each step discounted by e^(−r·dt), and an American option exercised wherever that pays more.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { unmetered, type WorkMeter } from "../workMeter";
import type { OptionTerms } from "./black-scholes-math";

export const OPTION_EXERCISES = ["american", "european"] as const;
export type OptionExercise = (typeof OPTION_EXERCISES)[number];

// QuantLib requires two steps at least; the cap keeps one formula's tree (steps² / 2 nodes) bounded.
export const MIN_TREE_STEPS = 2;
export const MAX_TREE_STEPS = 5000;

interface Tree {
  steps: number;
  jump: number;
  up: number;
  discount: number;
}

/** The tree's jump, up probability and step discount; #NUM! where the probability leaves [0, 1], as QuantLib refuses it. */
function treeOf({ years, rate, dividend, vol }: OptionTerms, steps: number): Tree | SpreadsheetError {
  const dt = years / steps;
  const jump = vol * Math.sqrt(dt);
  const up = 0.5 + (0.5 * (rate - dividend - (vol * vol) / 2) * dt) / jump;
  return up >= 0 && up <= 1 ? { steps, jump, up, discount: Math.exp(-rate * dt) } : NUM_ERROR;
}

const payoffAt = (terms: OptionTerms, tree: Tree, level: number, node: number): number => {
  const underlying = terms.spot * Math.exp((2 * node - level) * tree.jump);
  return Math.max(terms.type === "call" ? underlying - terms.strike : terms.strike - underlying, 0);
};

/** The values one level earlier: each node's discounted expectation, raised to its exercise value if American. */
function stepBack(values: readonly number[], terms: OptionTerms, tree: Tree, american: boolean): number[] {
  const level = values.length - 2;
  return values.slice(0, -1).map((down, node) => {
    const held = ((1 - tree.up) * down + tree.up * (values[node + 1] ?? 0)) * tree.discount;
    return american ? Math.max(held, payoffAt(terms, tree, level, node)) : held;
  });
}

/** The option's value at the root of a tree of `steps` steps (a whole number from MIN_TREE_STEPS to MAX_TREE_STEPS). */
export function binomialOptionPrice(terms: OptionTerms, steps: number, exercise: OptionExercise, meter: WorkMeter = unmetered): number | SpreadsheetError {
  if (!Number.isInteger(steps) || steps < MIN_TREE_STEPS || steps > MAX_TREE_STEPS) return NUM_ERROR;
  const tree = treeOf(terms, steps);
  if (!("up" in tree)) return tree;
  const american = exercise === "american";
  const atExpiry = Array.from({ length: steps + 1 }, (_, node) => payoffAt(terms, tree, steps, node));
  const atRoot = Array.from({ length: steps }).reduce<number[]>((values) => {
    meter(values.length);
    return stepBack(values, terms, tree, american);
  }, atExpiry);
  return atRoot[0] ?? NUM_ERROR;
}
