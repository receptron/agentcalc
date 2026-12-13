/**
 * CHANGEPOINTS' argument rules and its answer: the method's name, the penalty or count it takes, and the
 * shortest segment, checked before ruptures' search runs; then where each new segment starts.
 */

import { NUM_ERROR } from "../spreadsheet-errors";
import { unmetered, type WorkMeter } from "../workMeter";
import { l2Cost } from "./changepoint-cost-math";
import { changepoints, segmentStarts, type ChangepointMethod } from "./changepoint-math";
import type { Read } from "./table-args";

/** ruptures' default min_size. */
export const DEFAULT_MIN_SIZE = 2;

const METHODS: readonly ChangepointMethod[] = ["pelt", "binseg", "dynp"];

/** The method a name gives, in any case; null for any other name. */
export const methodNamed = (name: string): ChangepointMethod | null => METHODS.find((method) => method === name.toLowerCase()) ?? null;

export interface ChangepointSearch {
  method: ChangepointMethod;
  /** Pelt's penalty per segment, or the number of changes Binseg and Dynp look for. */
  amount: number;
  minSize: number;
}

/** A penalty above 0 for Pelt; a whole count from 0 for Binseg and Dynp. */
export const amountAllowed = (method: ChangepointMethod, amount: number): boolean =>
  method === "pelt" ? amount > 0 && Number.isFinite(amount) : Number.isInteger(amount) && amount >= 0;

/** A shortest segment that is a whole number from 1. */
export const minSizeAllowed = (minSize: number): boolean => Number.isInteger(minSize) && minSize >= 1;

/** Where each new segment of values starts, counted from 1; #NUM! for arguments or a series the search refuses. */
export function changepointStarts(values: readonly number[], search: ChangepointSearch, meter: WorkMeter = unmetered): Read<number[]> {
  if (!amountAllowed(search.method, search.amount) || !minSizeAllowed(search.minSize)) return NUM_ERROR;
  const breakpoints = changepoints(l2Cost(values), values.length, search.method, search.amount, search.minSize, meter);
  return Array.isArray(breakpoints) ? segmentStarts(breakpoints) : breakpoints;
}
