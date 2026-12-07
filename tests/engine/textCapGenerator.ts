// Formulas whose text answer lands around Excel's 32767-unit cap, each with the answer the cap rule
// gives it, worked out here independently of the engine: the text the formula would build without
// a cap, then cut (`&`, CONCATENATE) or refused (SUBSTITUTE, REPLACE, REPT with #VALUE!; CONCAT,
// TEXTJOIN with #CALC!). Pieces are REPT of "a", "b" or the astral "😀", which counts two units.

import { pick, type Random } from "./seededRandom.ts";

export const CAP_UNITS = 32767;
const ASTRAL = "😀";
// How far either side of the cap a generated answer lands, in units.
const REACH = 4;
const MAX_PIECES = 3;

type Character = "a" | "b" | typeof ASTRAL;
const CHARACTERS: readonly Character[] = ["a", "b", ASTRAL];

interface Piece {
  character: Character;
  count: number;
}

export interface CapCase {
  formula: string;
  /** The text answer, or the code of the error that refuses it. */
  expected: string;
}

const piece = (character: Character, count: number): Piece => ({ character, count });
const pieceText = ({ character, count }: Piece): string => character.repeat(count);
const pieceFormula = ({ character, count }: Piece): string => `REPT("${character}",${count})`;
const isHighSurrogate = (unit: number): boolean => unit >= 0xd800 && unit <= 0xdbff;

/** The first `CAP_UNITS` units of `text`, less a pair the cut would split. */
function cutModel(text: string): string {
  if (text.length <= CAP_UNITS) return text;
  const kept = text.slice(0, CAP_UNITS);
  return isHighSurrogate(kept.charCodeAt(CAP_UNITS - 1)) ? kept.slice(0, -1) : kept;
}

const refusedModel = (text: string, error: string): string => (text.length <= CAP_UNITS ? text : error);

/** A count of `character` whose text is `units` long, or shorter by one when an astral pair cannot fit. */
const countFor = (character: Character, units: number): number => Math.max(0, Math.floor(units / character.length));

/** A piece near `units` long, its length nudged by up to REACH units either way. */
function pieceNear(random: Random, units: number): Piece {
  const character = pick(random, CHARACTERS);
  const nudge = Math.floor(random() * (2 * REACH + 1)) - REACH;
  return piece(character, countFor(character, Math.min(CAP_UNITS, Math.max(0, units + nudge))));
}

/** One to three pieces whose total lands near the cap: a long first piece, short ones after it. */
function piecesAroundCap(random: Random): Piece[] {
  const first = pieceNear(random, CAP_UNITS - REACH);
  const extra = 1 + Math.floor(random() * (MAX_PIECES - 1));
  return [first, ...Array.from({ length: extra }, () => pieceNear(random, REACH))];
}

const ampersandCase = (pieces: Piece[]): CapCase => ({
  formula: `=${pieces.map(pieceFormula).join("&")}`,
  expected: pieces.reduce((joined, next) => cutModel(joined + pieceText(next)), ""),
});

const concatenateCase = (pieces: Piece[]): CapCase => ({
  formula: `=CONCATENATE(${pieces.map(pieceFormula).join(",")})`,
  expected: cutModel(pieces.map(pieceText).join("")),
});

const concatCase = (pieces: Piece[]): CapCase => ({
  formula: `=CONCAT(${pieces.map(pieceFormula).join(",")})`,
  expected: refusedModel(pieces.map(pieceText).join(""), "#CALC!"),
});

const textJoinCase = (pieces: Piece[]): CapCase => ({
  formula: `=TEXTJOIN(",",FALSE,${pieces.map(pieceFormula).join(",")})`,
  expected: refusedModel(pieces.map(pieceText).join(","), "#CALC!"),
});

const JOINS = [ampersandCase, concatenateCase, concatCase, textJoinCase];

/** SUBSTITUTE of every character of a piece by a short replacement: the length scales by its length. */
function substituteCase(random: Random): CapCase {
  const replacement = pick(random, ["", "x", "xy", ASTRAL]);
  const source = pieceNear(random, Math.round(CAP_UNITS / Math.max(1, replacement.length)));
  const text = pieceText(source).split(source.character).join(replacement);
  return { formula: `=SUBSTITUTE(${pieceFormula(source)},"${source.character}","${replacement}")`, expected: refusedModel(text, "#VALUE!") };
}

/** REPLACE of a piece's first character by another piece. */
function replaceCase(random: Random): CapCase {
  const [source, inserted] = [pieceNear(random, CAP_UNITS - REACH), pieceNear(random, REACH)];
  const text = pieceText(inserted) + pieceText(source).slice(source.character.length);
  return { formula: `=REPLACE(${pieceFormula(source)},1,1,${pieceFormula(inserted)})`, expected: refusedModel(text, "#VALUE!") };
}

/** REPT whose answer lands near the cap. */
function reptCase(random: Random): CapCase {
  const character = pick(random, CHARACTERS);
  const count = countFor(character, CAP_UNITS) + Math.floor(random() * (2 * REACH + 1)) - REACH;
  return { formula: `=REPT("${character}",${count})`, expected: refusedModel(character.repeat(count), "#VALUE!") };
}

/** One generated case: a join of pieces around the cap, or a SUBSTITUTE, REPLACE or REPT near it. */
export function capCase(random: Random): CapCase {
  const kind = Math.floor(random() * (JOINS.length + 3));
  const join = JOINS[kind];
  if (join) return join(piecesAroundCap(random));
  return [substituteCase, replaceCase, reptCase][kind - JOINS.length]?.(random) ?? reptCase(random);
}
