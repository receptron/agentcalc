/**
 * A fraction number section (`# ?/?`, `# ??/16`, `?/?`), read and written as Microsoft's "Number
 * format codes" page describes: the closest fraction whose denominator has no more digits than the
 * placeholders under `/`, or the numerator rounded to a written denominator. Pure: the section's code
 * (its literals already masked) in, text out.
 */

import { groupThousands } from "./digitGrouping";

type Placeholder = "0" | "#" | "?";

export interface FractionLayout {
  before: string;
  /** The integer placeholders of a mixed number; null for an improper fraction. */
  integer: Placeholder[] | null;
  /** Whether a comma among the integer placeholders groups its thousands. */
  grouping: boolean;
  between: string;
  numerator: Placeholder[];
  /** The placeholders that bound the denominator, or the denominator written out. */
  denominator: Placeholder[] | number;
  after: string;
}

const FRACTION = /^([^#0?/,]*?)(?:([#0?][#0?,]*)([^#0?/]+))?([#0?]+)\/([#0?]+|[1-9]\d*)([^#0?/]*)$/;
const DECIMAL_BASE = 10;
// What a placeholder writes where the number has no digit for it.
const MISSING: Record<Placeholder, string> = { "0": "0", "#": "", "?": " " };

const placeholdersOf = (run: string): Placeholder[] => Array.from(run).filter((char): char is Placeholder => char === "0" || char === "#" || char === "?");

/** The layout of a masked fraction section, or null when it is no fraction code. */
export function readFractionLayout(code: string): FractionLayout | null {
  const match = FRACTION.exec(code);
  if (!match) return null;
  const [, before = "", integer, between = "", numerator = "", denominator = "", after = ""] = match;
  const writtenDenominator = /^[1-9]\d*$/.test(denominator) ? Number(denominator) : null;
  return {
    before,
    integer: integer === undefined ? null : placeholdersOf(integer),
    grouping: integer?.includes(",") ?? false,
    between,
    numerator: placeholdersOf(numerator),
    denominator: writtenDenominator ?? placeholdersOf(denominator),
    after,
  };
}

interface Fraction {
  numerator: number;
  denominator: number;
}

interface Convergents {
  rest: number;
  previous: Fraction;
  current: Fraction;
}

const distance = (value: number, fraction: Fraction): number => Math.abs(value - fraction.numerator / fraction.denominator);

/** The fraction closest to `value` (not negative) with a denominator up to `limit`: the last
 *  continued-fraction convergent within the limit, or the best semiconvergent past it. */
export function closestFraction(value: number, limit: number): Fraction {
  const state: Convergents = { rest: value, previous: { numerator: 1, denominator: 0 }, current: { numerator: Math.floor(value), denominator: 1 } };
  while (state.rest - Math.floor(state.rest) > Number.EPSILON && state.current.denominator <= limit) {
    state.rest = 1 / (state.rest - Math.floor(state.rest));
    const term = Math.floor(state.rest);
    const next = {
      numerator: term * state.current.numerator + state.previous.numerator,
      denominator: term * state.current.denominator + state.previous.denominator,
    };
    if (next.denominator > limit) return betterOf(value, state, limit);
    [state.previous, state.current] = [state.current, next];
  }
  return state.current;
}

/** The convergent, or the largest semiconvergent within `limit`, whichever is closer to `value`. */
function betterOf(value: number, state: Convergents, limit: number): Fraction {
  const steps = Math.floor((limit - state.previous.denominator) / state.current.denominator);
  const semiconvergent = {
    numerator: steps * state.current.numerator + state.previous.numerator,
    denominator: steps * state.current.denominator + state.previous.denominator,
  };
  return steps > 0 && distance(value, semiconvergent) < distance(value, state.current) ? semiconvergent : state.current;
}

/** The fraction for `value` under `layout`'s denominator: rounded to a written one, else the closest. */
function fractionFor(value: number, denominator: Placeholder[] | number): Fraction {
  if (typeof denominator === "number") return { numerator: Math.round(value * denominator), denominator };
  return closestFraction(value, DECIMAL_BASE ** denominator.length - 1);
}

/** `digits` under `placeholders`, filled from the right; the first placeholder takes any overflow. */
function rightAligned(placeholders: Placeholder[], digits: string): string {
  const padding = placeholders.slice(0, Math.max(placeholders.length - digits.length, 0));
  return padding.map((placeholder) => MISSING[placeholder]).join("") + digits;
}

/** `digits` under `placeholders`, filled from the left: a denominator lines up on its slash. */
function leftAligned(placeholders: Placeholder[], digits: string): string {
  const padding = placeholders.slice(Math.min(digits.length, placeholders.length));
  return digits + padding.map((placeholder) => MISSING[placeholder]).join("");
}

/** The fraction part written, or spaces as wide when its numerator is 0 in a mixed number. */
function fractionText(layout: FractionLayout, fraction: Fraction, isMixed: boolean): string {
  const denominator = typeof layout.denominator === "number" ? String(layout.denominator) : leftAligned(layout.denominator, String(fraction.denominator));
  const text = `${rightAligned(layout.numerator, String(fraction.numerator))}/${denominator}`;
  return isMixed && fraction.numerator === 0 ? " ".repeat(text.length) : text;
}

/** `layout` written for `magnitude` (not negative). */
export function writeFraction(layout: FractionLayout, magnitude: number): string {
  if (layout.integer === null) return `${layout.before}${fractionText(layout, fractionFor(magnitude, layout.denominator), false)}${layout.after}`;
  const whole = Math.floor(magnitude);
  const fraction = fractionFor(magnitude - whole, layout.denominator);
  const carries = fraction.numerator === fraction.denominator;
  const integer = whole + (carries ? 1 : 0);
  const shown = carries ? { numerator: 0, denominator: fraction.denominator } : fraction;
  const digits = layout.grouping ? groupThousands(String(integer)) : String(integer);
  const integerText = integer === 0 && shown.numerator === 0 ? "0" : rightAligned(layout.integer, integer === 0 ? "" : digits);
  return `${layout.before}${integerText}${layout.between}${fractionText(layout, shown, true)}${layout.after}`;
}
