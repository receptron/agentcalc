// A cell of a spilled answer read back as a complex number, for the functions that write complex values as IM text.

import assert from "node:assert/strict";
import { parseComplex } from "../../src/engine/functions/complexText.ts";
import type { Complex } from "../../src/engine/functions/complexNumber.ts";
import type { CellValue } from "../../src/engine/types.ts";

/** A number, or complex text as the IM functions write it; anything else fails the test. */
export function complexOf(cell: CellValue): Complex {
  if (typeof cell === "number") return { re: cell, im: 0 };
  const read = typeof cell === "string" ? parseComplex(cell, (text) => (text.trim() === "" ? null : Number(text))) : null;
  assert.ok(read !== null, `not a number or complex text: ${JSON.stringify(cell)}`);
  return read.value;
}
