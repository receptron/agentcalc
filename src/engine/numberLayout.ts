/**
 * One number section of an Excel format code, read into its pieces and written for a number, as
 * Microsoft's "Number format codes" page describes: the digit placeholders `0` (a digit, or 0),
 * `#` (a digit, or nothing) and `?` (a digit, or a space), the decimal point, the comma that
 * groups thousands between placeholders, scales by a thousand after them and is dropped among the
 * decimals (`#.##0,00` written by another locale's convention), `%`, and exponent
 * form (`0.00E+00`). Pure: the section's code (its literals already masked) in, text out.
 */

import { groupThousands } from "./digitGrouping";
import { fixedText } from "./numberText";
import { atFifteenDigits, fifteenDigitsOf } from "./fifteenDigits";
import { writesNoDigits } from "./subnormalText";

type Placeholder = "0" | "#" | "?";
type Part = "integer" | "decimal" | "exponent";

type Piece =
  | { kind: "digit"; placeholder: Placeholder; part: Part }
  | { kind: "point" }
  | { kind: "comma"; part: Part }
  | { kind: "exponent"; letter: string; showsPlus: boolean }
  | { kind: "text"; text: string };

export interface NumberLayout {
  pieces: Piece[];
  grouping: boolean;
  /** A thousand for each scaling comma. */
  divisor: number;
  percents: number;
}

const PLACEHOLDERS = new Set(["0", "#", "?"]);
// A fraction, a fill, a text placeholder or a bracket (a condition, elapsed time) is no number
// section this reads.
const DECLINED = new Set(["/", "*", "@", "[", "]"]);
const THOUSAND = 1000;
const PERCENT_SCALE = 100;
const DECIMAL_BASE = 10;
const MAX_DECIMALS = 127;
// A mantissa that groups thousands spans at least this many digits: `0,0E+00` writes -1234.5 as `-1,235E+00`.
const GROUPED_MANTISSA_WIDTH = 4;

interface Reading {
  pieces: Piece[];
  part: Part;
  declined: boolean;
}

const isPlaceholder = (char: string): char is Placeholder => PLACEHOLDERS.has(char);

/** Whether `code` at `index` starts an exponent (`E+`, `e-`) that has placeholders before and after it. */
function startsExponent(code: string, index: number, reading: Reading): boolean {
  const pair = code.slice(index, index + 2);
  if (!/^[Ee][+-]$/.test(pair) || reading.part === "exponent") return false;
  return reading.pieces.some((piece) => piece.kind === "digit") && /[0#?]/.test(code.slice(index + 2));
}

/** Read the piece at `index` into `reading`; answers the index after it. */
function readPiece(code: string, index: number, reading: Reading): number {
  const char = code[index] ?? "";
  if (startsExponent(code, index, reading)) {
    reading.pieces.push({ kind: "exponent", letter: char, showsPlus: code[index + 1] === "+" });
    reading.part = "exponent";
    return index + 2;
  }
  if (isPlaceholder(char)) reading.pieces.push({ kind: "digit", placeholder: char, part: reading.part });
  else if (char === "." && reading.part === "integer") {
    reading.pieces.push({ kind: "point" });
    reading.part = "decimal";
  } else if (char === ",") reading.pieces.push({ kind: "comma", part: reading.part });
  else if (DECLINED.has(char)) reading.declined = true;
  else reading.pieces.push({ kind: "text", text: char });
  return index + 1;
}

const isIntegerDigit = (piece: Piece | undefined): boolean => piece?.kind === "digit" && piece.part === "integer";

const isBetweenIntegerDigits = (pieces: Piece[], index: number): boolean =>
  pieces.slice(0, index).some(isIntegerDigit) && pieces.slice(index + 1).some(isIntegerDigit);

interface CommaReading {
  pieces: Piece[];
  grouping: boolean;
  divisor: number;
}

type CommaRole = "grouping" | "scaling" | "dropped" | "text";

/** Whether the last piece before `index` that is not a comma is a placeholder outside the exponent. */
function followsPlaceholder(pieces: Piece[], index: number): boolean {
  const previous = pieces.slice(0, index).findLast((piece) => piece.kind !== "comma");
  return previous?.kind === "digit" && previous.part !== "exponent";
}

/** Whether the comma at `index` stands after the point with a decimal placeholder still to come. */
function precedesDecimalDigit(pieces: Piece[], index: number): boolean {
  const comma = pieces[index];
  return comma?.kind === "comma" && comma.part === "decimal" && pieces.slice(index + 1).some((piece) => piece.kind === "digit" && piece.part === "decimal");
}

function commaRole(pieces: Piece[], index: number): CommaRole {
  if (isBetweenIntegerDigits(pieces, index)) return "grouping";
  if (precedesDecimalDigit(pieces, index)) return "dropped";
  return followsPlaceholder(pieces, index) ? "scaling" : "text";
}

const COMMA_TEXT: Piece = { kind: "text", text: "," };

/** A comma between integer placeholders groups thousands; one after the point with a decimal
 *  placeholder after it is dropped; one right after a placeholder (or after such a comma) scales by
 *  a thousand; any other comma is the text ",". */
function classifyCommas(pieces: Piece[]): CommaReading {
  const roles = pieces.map((piece, index) => (piece.kind === "comma" ? commaRole(pieces, index) : null));
  return {
    pieces: pieces.flatMap((piece, index) => (roles[index] === "text" ? [{ ...COMMA_TEXT }] : piece.kind === "comma" ? [] : [piece])),
    grouping: roles.includes("grouping"),
    divisor: roles.reduce((divisor, role) => (role === "scaling" ? divisor * THOUSAND : divisor), 1),
  };
}

const digitsOf = (pieces: Piece[], part: Part): Placeholder[] =>
  pieces.flatMap((piece) => (piece.kind === "digit" && piece.part === part ? [piece.placeholder] : []));

/** The decimal places `layout` writes: one per placeholder after the point, whatever it is (`0.0#?`
 *  is three), none without a point; the exponent's own digits are not among them. */
export const decimalPlaces = (layout: NumberLayout): number => digitsOf(layout.pieces, "decimal").length;

/** Whether `layout` has more decimal placeholders than Excel writes. */
export const exceedsDecimals = (layout: NumberLayout): boolean => decimalPlaces(layout) > MAX_DECIMALS;

/** Whether the integer placeholders stand together, so grouped digits can be written as one run. */
function integerDigitsAdjacent(pieces: Piece[]): boolean {
  const indices = pieces.flatMap((piece, index) => (isIntegerDigit(piece) ? [index] : []));
  return indices.every((position, order) => order === 0 || position === (indices[order - 1] ?? position) + 1);
}

/** The layout of a masked number section, or null for one this does not read: no placeholder, a
 *  fraction, a fill, `@`, a bracket, or an exponent with no integer placeholder. */
export function readNumberLayout(code: string): NumberLayout | null {
  const reading: Reading = { pieces: [], part: "integer", declined: false };
  const cursor = { at: 0 };
  while (cursor.at < code.length) cursor.at = readPiece(code, cursor.at, reading);
  if (reading.declined || !reading.pieces.some((piece) => piece.kind === "digit")) return null;
  const { pieces, grouping, divisor } = classifyCommas(reading.pieces);
  const mantissa = digitsOf(pieces, "integer");
  const isExponent = pieces.some((piece) => piece.kind === "exponent");
  if (isExponent && mantissa.length === 0) return null;
  const percents = pieces.filter((piece) => piece.kind === "text" && piece.text === "%").length;
  return { pieces, grouping, divisor, percents };
}

// What a placeholder writes where the number has no digit for it.
const MISSING: Record<Placeholder, string> = { "0": "0", "#": "", "?": " " };

/** The text of each integer placeholder: digits filled from the right, the first placeholder
 *  taking every digit left over (`0` with 1234 is 1234). */
function integerFills(placeholders: Placeholder[], digits: string): string[] {
  return placeholders.map((placeholder, index) => {
    const digitIndex = digits.length - placeholders.length + index;
    if (index === 0 && digitIndex > 0) return digits.slice(0, digitIndex + 1);
    return digitIndex >= 0 ? (digits[digitIndex] ?? "") : MISSING[placeholder];
  });
}

/** The integer fills as one grouped run in the first placeholder; the spaces `?` leaves stay in front. */
function groupedRun(fills: string[]): string[] {
  const run = fills.join("");
  const digits = run.trimStart();
  return [run.slice(0, run.length - digits.length) + groupThousands(digits), ...fills.slice(1).map(() => "")];
}

/** The integer fills grouped as one run would be, each placeholder keeping its own characters and a
 *  separator going to the placeholder whose digit follows it, so text between the placeholders stays
 *  where it is (`# ##0,00` writes 1235 as ` 1,235`). */
function groupedAcrossText(fills: string[]): string[] {
  const [run = ""] = groupedRun(fills);
  const slotOfCharacter = fills.flatMap((fill, slot) => Array.from(fill, () => slot));
  const grouped = fills.map(() => "");
  Array.from(run).reduce((character, written) => {
    const slot = slotOfCharacter[character] ?? fills.length - 1;
    grouped[slot] += written;
    return written === "," ? character : character + 1;
  }, 0);
  return grouped;
}

/** The grouped integer fills: one run when the placeholders stand together, else in place. */
const groupedFills = (pieces: Piece[], fills: string[]): string[] => (integerDigitsAdjacent(pieces) ? groupedRun(fills) : groupedAcrossText(fills));

/** The text of each decimal placeholder: the digit, except that a zero at or after the last digit
 *  that is not zero is written as nothing under `#` and a space under `?`, even before a `0`
 *  (`0.0#0` writes 1.5 as 1.50). */
function decimalFills(placeholders: Placeholder[], fraction: string): string[] {
  const lastSignificant = Array.from(fraction).findLastIndex((digit) => digit !== "0");
  return placeholders.map((placeholder, index) => (index <= lastSignificant ? (fraction[index] ?? "0") : MISSING[placeholder]));
}

interface Fills {
  integer: string[];
  decimal: string[];
  /** The point, with the whole digits in front when no integer placeholder holds them (`.00`). */
  point: string;
  /** `E+` or `e-`, as the exponent's sign and the code ask. */
  marker: string;
  exponent: string;
}

function writePieces(pieces: Piece[], fills: Fills): string {
  const used: Record<Part, number> = { integer: 0, decimal: 0, exponent: 0 };
  return pieces
    .map((piece) => {
      if (piece.kind === "text") return piece.text;
      if (piece.kind === "point") return fills.point;
      if (piece.kind === "exponent") return fills.marker;
      if (piece.kind === "comma") return ",";
      const order = used[piece.part]++;
      if (piece.part === "exponent") return order === 0 ? fills.exponent : "";
      return fills[piece.part][order] ?? "";
    })
    .join("");
}

type ExponentFills = Pick<Fills, "marker" | "exponent">;

/** `layout` written for a non-negative `value`, with `exponent` as the marker and digits of an
 *  exponent form, and `zeroWhole` as the whole digits of a value below 1; null past 127 decimals. */
function writePlain(layout: NumberLayout, value: number, exponent: ExponentFills, zeroWhole = ""): string | null {
  const decimals = digitsOf(layout.pieces, "decimal");
  const text = exceedsDecimals(layout) ? null : fixedText(value, decimals.length, true);
  if (typeof text !== "string") return null;
  const [whole = "", fraction = ""] = text.split(".");
  const wholeDigits = whole === "0" ? zeroWhole : whole;
  const placeholders = digitsOf(layout.pieces, "integer");
  const integer = integerFills(placeholders, wholeDigits);
  const point = placeholders.length === 0 ? `${wholeDigits}.` : ".";
  const fills = { integer: layout.grouping ? groupedFills(layout.pieces, integer) : integer, decimal: decimalFills(decimals, fraction), point, ...exponent };
  return writePieces(layout.pieces, fills);
}

/** `value` times ten to `power`, shifted in decimal so 1.23 stays 1.23 and not 1.2299999. */
function shifted(value: number, power: number): number {
  const [mantissa = "0", exponent = "0"] = value.toExponential().split("e");
  return Number(`${mantissa}e${Number(exponent) + power}`);
}

/** The exponent that leaves `step` integer digits (a multiple of `step` in engineering form),
 *  moved up when rounding the mantissa to `decimals` carries it to the next power. Taken from the
 *  decimal digits, not log10, which is 15 for 999999999999999. */
function exponentFor(value: number, step: number, decimals: number): number {
  const exponent = Math.floor(fifteenDigitsOf(value).exponent / step) * step;
  const rounded = Number(fixedText(shifted(value, -exponent), decimals, true));
  return rounded >= DECIMAL_BASE ** step ? exponent + step : exponent;
}

/** The marker (`E+`, `e-`) and the digits `layout` writes for `exponent`. */
function exponentFills(layout: NumberLayout, exponent: number): ExponentFills {
  const marker = layout.pieces.find((piece) => piece.kind === "exponent");
  const showsPlus = marker?.kind === "exponent" && marker.showsPlus;
  const sign = exponent < 0 ? "-" : showsPlus ? "+" : "";
  const width = digitsOf(layout.pieces, "exponent").filter((placeholder) => placeholder !== "#").length;
  const letter = marker?.kind === "exponent" ? marker.letter : "E";
  return { marker: `${letter}${sign}`, exponent: String(Math.abs(exponent)).padStart(width, "0") };
}

/** The digits the mantissa spans, of which the exponent is a multiple: one per integer placeholder
 *  (`##0.0E+0` is engineering form), at least four when it groups thousands. */
function mantissaWidth(layout: NumberLayout): number {
  const placeholders = digitsOf(layout.pieces, "integer").length;
  return layout.grouping ? Math.max(placeholders, GROUPED_MANTISSA_WIDTH) : placeholders;
}

/** `layout` in exponent form for a mantissa of 0: every integer digit the mantissa spans 0, under `#`
 *  too (`000.0E+0`, `0.E+00`, `0,000E+00`). */
const writeZeroMantissa = (layout: NumberLayout, exponent: number): string | null =>
  writePlain(layout, 0, exponentFills(layout, exponent), "0".repeat(mantissaWidth(layout)));

/** `layout` in exponent form for a non-negative `scaled`, read at its 15 digits first so the
 *  mantissa is rounded from those and not from a shifted binary value. */
function writeExponentForm(layout: NumberLayout, scaled: number): string | null {
  const value = atFifteenDigits(scaled);
  if (value === 0) return writeZeroMantissa(layout, 0);
  const exponent = exponentFor(value, mantissaWidth(layout), decimalPlaces(layout));
  return writePlain(layout, shifted(value, -exponent), exponentFills(layout, exponent));
}

/** `layout` in exponent form for a number with no digits: a zero mantissa whose exponent is minus its
 *  width (`0.00E-01`, `000.00E-03`), as if the zero digits stood after the point. */
const writeDigitlessExponentForm = (layout: NumberLayout): string | null => writeZeroMantissa(layout, -mantissaWidth(layout));

const isExponentLayout = (layout: NumberLayout): boolean => layout.pieces.some((piece) => piece.kind === "exponent");

/** `magnitude` scaled by the layout's percents and commas. */
const scaledBy = (layout: NumberLayout, magnitude: number): number => (magnitude * PERCENT_SCALE ** layout.percents) / layout.divisor;

/** Whether `layout` writes `magnitude` in exponent form with no digits: its scaled value is subnormal (subnormalText.ts). */
export const writesDigitlessExponent = (layout: NumberLayout, magnitude: number): boolean =>
  isExponentLayout(layout) && writesNoDigits(scaledBy(layout, magnitude));

/** `layout` written for `magnitude` (not negative): scaled by its percents and commas first. */
export function writeNumberLayout(layout: NumberLayout, magnitude: number): string | null {
  const scaled = scaledBy(layout, magnitude);
  if (!isExponentLayout(layout)) return writePlain(layout, scaled, { marker: "", exponent: "" });
  return writesNoDigits(scaled) ? writeDigitlessExponentForm(layout) : writeExponentForm(layout, scaled);
}
