/**
 * A fraction number section (`# ?/?`, `# ??/16`, `?/?`, `0 1/8`), read and written as Excel writes
 * it: the last continued-fraction convergent whose denominator has no more digits than the
 * placeholders under `/`, or the numerator rounded to a written denominator. Pure: the section's code
 * (its literals already masked) in, text out.
 */

import { readNumberLayout, writeNumberLayout } from "./numberLayout";

type Placeholder = "0" | "#" | "?";

export interface FractionLayout {
  before: string;
  /** The integer part's code (placeholders, commas, text between them); null for an improper fraction. */
  integer: string | null;
  between: string;
  /** The numerator's placeholders, or the digits written in their place (`0 1/8`). */
  numerator: Placeholder[] | string;
  /** The placeholders that bound the denominator, or the denominator written out. */
  denominator: Placeholder[] | number;
  after: string;
  /** How many `%` scale the number by a hundred. */
  percents: number;
}

// before, then an integer part from its first placeholder to its last, the text between it and the
// numerator, the numerator, `/`, the denominator, and what follows. A decimal point makes no fraction.
const FRACTION = /^([^#0?/.]*?)(?:([#0?](?:[^/.]*[#0?])?)([^#0-9?/.]+))?([#0?]+|[1-9]\d*)\/([#0?]+|[1-9]\d*)([^#0?/.]*)$/;
const WRITTEN_NUMBER = /^[1-9]\d*$/;
const DECIMAL_BASE = 10;
const PERCENT_SCALE = 100;
// What a placeholder writes where the number has no digit for it.
const MISSING: Record<Placeholder, string> = { "0": "0", "#": "", "?": " " };

const placeholdersOf = (run: string): Placeholder[] => Array.from(run).filter((char): char is Placeholder => char === "0" || char === "#" || char === "?");

/** The layout of a masked fraction section, or null when it is no fraction code. */
export function readFractionLayout(code: string): FractionLayout | null {
  const match = FRACTION.exec(code);
  if (!match) return null;
  const [, before = "", integer, between = "", numerator = "", denominator = "", after = ""] = match;
  return {
    before,
    integer: integer ?? null,
    between,
    numerator: WRITTEN_NUMBER.test(numerator) ? numerator : placeholdersOf(numerator),
    denominator: WRITTEN_NUMBER.test(denominator) ? Number(denominator) : placeholdersOf(denominator),
    after,
    percents: Array.from(before + between + after).filter((char) => char === "%").length,
  };
}

interface Fraction {
  numerator: number;
  denominator: number;
}

/** The last continued-fraction convergent of `value` (not negative) with a denominator up to
 *  `limit`, its terms computed in floating point as Excel computes them: 0.99 under `??` is 98/99. */
export function closestFraction(value: number, limit: number): Fraction {
  const state = { rest: value, previous: { numerator: 1, denominator: 0 }, current: { numerator: Math.floor(value), denominator: 1 } };
  while (state.rest - Math.floor(state.rest) > Number.EPSILON) {
    state.rest = 1 / (state.rest - Math.floor(state.rest));
    const term = Math.floor(state.rest);
    const next = {
      numerator: term * state.current.numerator + state.previous.numerator,
      denominator: term * state.current.denominator + state.previous.denominator,
    };
    if (next.denominator > limit) return state.current;
    [state.previous, state.current] = [state.current, next];
  }
  return state.current;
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

/** `digits` under `placeholders`, filled from the left: a `?` denominator lines up on its slash. */
function leftAligned(placeholders: Placeholder[], digits: string): string {
  const padding = placeholders.slice(Math.min(digits.length, placeholders.length));
  return digits + padding.map((placeholder) => MISSING[placeholder]).join("");
}

function denominatorText(denominator: Placeholder[] | number, digits: string): string {
  if (typeof denominator === "number") return String(denominator);
  return denominator.includes("?") ? leftAligned(denominator, digits) : rightAligned(denominator, digits);
}

/** `numerator/denominator` as the layout writes it. */
function fractionText(layout: FractionLayout, fraction: Fraction): string {
  const numerator = typeof layout.numerator === "string" ? layout.numerator : rightAligned(layout.numerator, String(fraction.numerator));
  return `${numerator}/${denominatorText(layout.denominator, String(fraction.denominator))}`;
}

const hasPlaceholder = (numerator: Placeholder[] | string, placeholder: Placeholder): boolean =>
  typeof numerator !== "string" && numerator.includes(placeholder);

/** What a mixed number writes after its integer for a fraction of 0: the fraction under `0`
 *  placeholders, spaces as wide under `?`, and nothing (the gap before it included) otherwise. */
function zeroFractionPart(layout: FractionLayout, fraction: Fraction): string {
  const text = fractionText(layout, fraction);
  if (hasPlaceholder(layout.numerator, "0")) return layout.between + text;
  return hasPlaceholder(layout.numerator, "?") ? layout.between + " ".repeat(text.length) : "";
}

/** The gap and fraction after the integer: a `#` numerator after an integer that writes nothing
 *  takes no gap (`# #/#` writes 0.5 as 1/2). */
function fractionPart(layout: FractionLayout, fraction: Fraction, writtenInteger: string): string {
  if (fraction.numerator === 0) return zeroFractionPart(layout, fraction);
  const onlyHashes = typeof layout.numerator !== "string" && layout.numerator.every((placeholder) => placeholder === "#");
  return (writtenInteger === "" && onlyHashes ? "" : layout.between) + fractionText(layout, fraction);
}

/** The integer part written for `integer`; 0 with no fraction beside it is written `0`. */
function integerText(code: string, integer: number, fraction: Fraction): string {
  if (integer === 0 && fraction.numerator === 0) return "0";
  const layout = readNumberLayout(code);
  return (layout && writeNumberLayout(layout, integer)) ?? String(integer);
}

function mixedNumber(layout: FractionLayout, code: string, value: number): string {
  const whole = Math.floor(value);
  const fraction = fractionFor(value - whole, layout.denominator);
  const carries = fraction.numerator === fraction.denominator;
  const shown = carries ? { numerator: 0, denominator: fraction.denominator } : fraction;
  const integer = integerText(code, whole + (carries ? 1 : 0), shown);
  return `${layout.before}${integer}${fractionPart(layout, shown, integer)}${layout.after}`;
}

/** `layout` written for `magnitude` (not negative), scaled by its percents first. */
export function writeFraction(layout: FractionLayout, magnitude: number): string {
  const value = magnitude * PERCENT_SCALE ** layout.percents;
  if (layout.integer !== null) return mixedNumber(layout, layout.integer, value);
  return `${layout.before}${fractionText(layout, fractionFor(value, layout.denominator))}${layout.after}`;
}
