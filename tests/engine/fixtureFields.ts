// Typed reads of a parsed JSON fixture: a non-empty list under a key, and a number or text field of one entry.

import assert from "node:assert/strict";

const fieldOf = (value: unknown, field: string): unknown => (typeof value === "object" && value !== null ? Reflect.get(value, field) : undefined);

/** The non-empty list under `key`. */
export function fixtureList(fixture: unknown, key: string): unknown[] {
  const list = fieldOf(fixture, key);
  assert.ok(Array.isArray(list) && list.length > 0, key);
  return list;
}

export function numberField(value: unknown, field: string): number {
  const read = fieldOf(value, field);
  assert.ok(typeof read === "number", field);
  return read;
}

export function textField(value: unknown, field: string): string {
  const read = fieldOf(value, field);
  assert.ok(typeof read === "string", field);
  return read;
}
