// The reference fixtures the generator scripts write: `{ "cases": [...] }` under tests/engine/fixtures.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/** The cases of `fixtures/<fileName>`, each checked by `isCase`; the fixture must hold at least one. */
export function referenceCases<T>(fileName: string, isCase: (value: unknown) => value is T): T[] {
  const parsed: unknown = JSON.parse(readFileSync(new URL(`./fixtures/${fileName}`, import.meta.url), "utf8"));
  const cases: unknown = typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, "cases") : undefined;
  assert.ok(Array.isArray(cases) && cases.length > 0 && cases.every(isCase), `${fileName} holds cases`);
  return cases.filter(isCase);
}

/** The entries of `fixtures/<fileName>`, a top-level list, that `isCase` accepts; any other entry is skipped. */
export function listedCases<T>(fileName: string, isCase: (value: unknown) => value is T): T[] {
  const parsed: unknown = JSON.parse(readFileSync(new URL(`./fixtures/${fileName}`, import.meta.url), "utf8"));
  return Array.isArray(parsed) ? parsed.filter(isCase) : [];
}

/** Whether `value` is a number. */
export const isNumber = (value: unknown): value is number => typeof value === "number";

/** `value`'s entry under `key`, where `value` is an object. */
export const field = (value: unknown, key: string): unknown => (typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined);
