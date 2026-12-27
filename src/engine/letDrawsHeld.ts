/**
 * A LET the union reading asks about (`chosenAnswer`, unionCalls.ts) has its bindings evaluated, in order, to look for a
 * union, and where none is found LET evaluates them again. Its leading bindings that are direct draws are therefore
 * drawn once, ahead, and written as the values held for them, as LET itself binds a draw; the probe and LET then read
 * the same value. Permitted in the run: a direct draw, held; a LAMBDA, a reference or a union, which both read on
 * without evaluating, left as written. The run stops at anything else, and after a draw whose value the probe does not
 * write in, since the probe reads nothing past either. Pure: finding a draw and holding its value are injected.
 */

import { callParts } from "./unionCalls";
import { isValidName } from "./boundNames";
import { parseLambda, substituteNames, type Binding } from "./nameBinding";
import { isSoleReference } from "./spillCandidate";
import { isUnion } from "./referenceAreas";

/** What holding a LET's leading draws needs. */
export interface DrawHolding {
  isDirectDraw: (text: string) => boolean;
  /** The text standing for `written`'s value, held, and whether the probe writes that value in and reads on. */
  hold: (written: string) => { text: string; readsOn: boolean };
}

/** A LET's names and the texts bound to them, as written; null for no LET or a malformed one, which the probe leaves. */
function letPairs(text: string): { pairs: { name: string; written: string }[]; args: string[] } | null {
  const call = callParts(text);
  if (call?.name !== "LET" || call.args.length < 3 || call.args.length % 2 === 0) return null;
  const pairs = Array.from({ length: (call.args.length - 1) / 2 }, (_, index) => ({
    name: call.args[2 * index]?.trim() ?? "",
    written: call.args[2 * index + 1] ?? "",
  }));
  return pairs.every(({ name }) => isValidName(name)) ? { pairs, args: call.args } : null;
}

/** Whether the LET `text` binds a direct draw before anything the run stops at, so the probe draws it. */
export function bindsDrawFirst(text: string, isDirectDraw: (text: string) => boolean): boolean {
  const pairs = letPairs(text)?.pairs ?? [];
  const firstAt = pairs.findIndex(({ name, written }) => passedAsWritten(name, written) === null);
  const passed = pairs.slice(0, Math.max(firstAt, 0)).flatMap(({ name, written }) => passedAsWritten(name, written) ?? []);
  return firstAt !== -1 && isDirectDraw(substituteNames(pairs[firstAt]?.written ?? "", passed));
}

/** The LET `text` with its leading direct draws written as held values, or null when it binds none first. */
export function letWithLeadingDrawsHeld(text: string, holding: DrawHolding): string | null {
  const parts = letPairs(text);
  if (parts === null) return null;
  const args = [...parts.args];
  const bindings: Binding[] = [];
  const drawn = { count: 0 };
  parts.pairs.every(({ name, written }, index) => {
    const bound = substituteNames(written, bindings);
    const passed = passedAsWritten(name, bound);
    if (passed !== null) return bindings.push(passed) > 0;
    if (!holding.isDirectDraw(bound)) return false;
    const held = holding.hold(bound);
    args[2 * index + 1] = held.text;
    bindings.push({ name, text: held.text });
    drawn.count += 1;
    return held.readsOn;
  });
  return drawn.count === 0 ? null : `LET(${args.join(",")})`;
}

/** How LET binds `written` without evaluating it, where the probe reads on past it too: a LAMBDA, a reference, a union. */
function passedAsWritten(name: string, written: string): Binding | null {
  const lambda = parseLambda(written);
  if (lambda) return { name, lambda };
  return isSoleReference(written) || isUnion(written) ? { name, text: written.trim() } : null;
}
