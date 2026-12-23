// Type guards for the values a parsed JSON fixture holds.

import { isObject } from "./referenceTableCase.ts";

export const field = (value: object, name: string): unknown => Reflect.get(value, name);
export const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((cell) => typeof cell === "number");
export const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((cell) => typeof cell === "string");
export const isMatrix = (value: unknown): value is number[][] => Array.isArray(value) && value.every(isNumbers);
export const isStringGrid = (value: unknown): value is string[][] => Array.isArray(value) && value.every(isStrings);

/** A fixture case: an object with a formula, a number for its tolerance, and an array under each of `lists`. */
export const isToleranceCase = (value: unknown, lists: readonly string[]): value is object =>
  isObject(value) &&
  typeof Reflect.get(value, "formula") === "string" &&
  typeof Reflect.get(value, "tolerance") === "number" &&
  lists.every((list) => Array.isArray(Reflect.get(value, list)));
