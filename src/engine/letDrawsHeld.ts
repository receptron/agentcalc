/**
 * A LET the union reading asks about (`chosenAnswer`, unionCalls.ts) has its bindings evaluated, in order, to look for a
 * union, and where none is found LET evaluates them again. Its leading bindings that are direct draws are therefore
 * drawn once, as the union reading reaches the LET, and written as the values held for them, as LET itself binds a
 * draw; the probe and LET then read the same value. Permitted in the run, each naming no binding before it: a direct
 * draw, held; a reference or a union as written, which both read on past without evaluating, left as written. The run
 * stops at anything else, a LAMBDA included, and after a draw the probe does not write in as LET reads it, since past
 * either the two readings may differ. Pure: finding a draw and holding its value are injected.
 */

import { callParts } from "./unionCalls";
import { isValidName } from "./boundNames";
import { isSoleReference } from "./spillCandidate";
import { isUnion } from "./referenceAreas";
import { NAME_SOURCE } from "./nameCharacters";
import { runsOutsideFixedRowCells } from "./fixedRowColumn";

/** What holding a LET's leading draws needs. */
export interface DrawHolding {
  isDirectDraw: (text: string) => boolean;
  /** The text standing for `written`'s value, held, and whether the probe writes that value in and reads on. */
  hold: (written: string) => { text: string; readsOn: boolean };
}

// Only `LET(` as the rewrite writes it: a spaced name or a bracket around the call reads otherwise where it is written.
const WRITTEN_AS_LET_CALL = /^\s*LET\(/i;

/** A LET's names and the texts bound to them, as written; null for no LET or a malformed one, which the probe leaves. */
function letPairs(text: string): { pairs: { name: string; written: string }[]; args: string[] } | null {
  const call = WRITTEN_AS_LET_CALL.test(text) ? callParts(text) : null;
  if (call?.name !== "LET" || call.args.length < 3 || call.args.length % 2 === 0) return null;
  const pairs = Array.from({ length: (call.args.length - 1) / 2 }, (_, index) => ({
    name: call.args[2 * index]?.trim() ?? "",
    written: call.args[2 * index + 1] ?? "",
  }));
  return pairs.every(({ name }) => isValidName(name)) ? { pairs, args: call.args } : null;
}

/** Whether the LET `text` binds a direct draw before anything the run stops at, so the probe draws it. */
export const bindsDrawFirst = (text: string, isDirectDraw: (text: string) => boolean): boolean =>
  letWithLeadingDrawsHeld(text, { isDirectDraw, hold: (written) => ({ text: written, readsOn: false }) }) !== null;

/** The LET `text` with its leading direct draws written as held values, or null when it binds none first. */
export function letWithLeadingDrawsHeld(text: string, holding: DrawHolding): string | null {
  const parts = letPairs(text);
  if (parts === null) return null;
  const args = [...parts.args];
  const earlier: string[] = [];
  const drawn = { count: 0 };
  parts.pairs.every(({ name, written }, index) => {
    if (namesAny(written, earlier)) return false;
    earlier.push(name.toUpperCase());
    if (isSoleReference(written.trim()) || isUnion(written)) return true;
    if (!holding.isDirectDraw(written)) return false;
    const held = holding.hold(written);
    args[2 * index + 1] = held.text;
    drawn.count += 1;
    return held.readsOn;
  });
  return drawn.count === 0 ? null : `LET(${args.join(",")})`;
}

// Every run spelled as a name, wherever it is written (a range's end, a sheet, text), but a fixed-row cell's column: the check fails closed.
const NAME_RUN = new RegExp(NAME_SOURCE, "gu");

/** Whether `written` names any of the `earlier` names (upper case) anywhere: the probe and LET may each write a bound
 *  name in differently (a reference bracketed or not, a LAMBDA's captured names), so the run reads none. */
const namesAny = (written: string, earlier: readonly string[]): boolean =>
  runsOutsideFixedRowCells(NAME_RUN, written).some((run) => earlier.includes(run.toUpperCase()));
