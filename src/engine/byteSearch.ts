/**
 * SEARCHB's wildcard match: SEARCH's, except that `?` stands for one byte, so it matches a
 * single-byte character and never a double-byte one (`SEARCHB("?","漢ABC")` passes over the kanji and
 * is 3). Characters are compared as SEARCH compares them, each folded (searchFold.ts) and then without
 * case. Pure.
 */

import { characterBytes } from "./byteText";
import { searchFoldedText } from "./searchFold";

type Token = { kind: "any" } | { kind: "one" } | { kind: "literal"; folded: string };

interface Character {
  readonly folded: string;
  readonly singleByte: boolean;
  /** Where the character starts in the written text, in UTF-16 units. */
  readonly unit: number;
}

// `~` escapes only `?`, `*` and `~`, as SEARCH reads it; before any other character it is a `~` itself.
const SEARCH_TOKEN = /~([?*~])|[\s\S]/gu;

function tokenOf(token: string, escaped: string | undefined): Token {
  if (escaped === undefined && token === "*") return { kind: "any" };
  if (escaped === undefined && token === "?") return { kind: "one" };
  return { kind: "literal", folded: searchFoldedText(escaped ?? token) };
}

const tokensOf = (find: string): Token[] => Array.from(find.matchAll(SEARCH_TOKEN), ([token, escaped]) => tokenOf(token, escaped));

function charactersOf(text: string): Character[] {
  const place = { unit: 0 };
  return Array.from(text, (character) => {
    const unit = place.unit;
    place.unit += character.length;
    return { folded: searchFoldedText(character), singleByte: characterBytes(character) === 1, unit };
  });
}

const ASCII_LIMIT = 0x80;

/** A UTF-16 unit as a regular expression with the `i` flag (and no `u`) compares it. */
function canonicalUnit(unit: string): string {
  const upper = unit.toUpperCase();
  if (upper.length !== 1) return unit;
  return unit.charCodeAt(0) >= ASCII_LIMIT && upper.charCodeAt(0) < ASCII_LIMIT ? unit : upper;
}

const sameWithoutCase = (left: string, right: string): boolean =>
  left.length === right.length &&
  Array.from({ length: left.length }).every((_, index) => canonicalUnit(left.charAt(index)) === canonicalUnit(right.charAt(index)));

function matchesOne(token: Token, character: Character): boolean {
  if (token.kind === "one") return character.singleByte;
  return token.kind === "literal" && sameWithoutCase(token.folded, character.folded);
}

interface Cursor {
  token: number;
  character: number;
  /** The last `*` seen and the character it was last tried to end before, or -1 for none. */
  anyToken: number;
  anyCharacter: number;
}

/** One step of the greedy wildcard walk; true, false, or null to go on. */
function step(tokens: readonly Token[], characters: readonly Character[], cursor: Cursor): boolean | null {
  if (cursor.token === tokens.length) return true;
  const token = tokens[cursor.token];
  const character = characters[cursor.character];
  if (token?.kind === "any") Object.assign(cursor, { anyToken: cursor.token, anyCharacter: cursor.character, token: cursor.token + 1 });
  else if (token !== undefined && character !== undefined && matchesOne(token, character))
    Object.assign(cursor, { token: cursor.token + 1, character: cursor.character + 1 });
  else if (cursor.anyToken >= 0 && cursor.anyCharacter < characters.length)
    Object.assign(cursor, { token: cursor.anyToken + 1, anyCharacter: cursor.anyCharacter + 1, character: cursor.anyCharacter + 1 });
  else return false;
  return null;
}

/** Whether the pattern matches some run of characters starting at `first`. */
function matchesFrom(tokens: readonly Token[], characters: readonly Character[], first: number): boolean {
  const cursor: Cursor = { token: 0, character: first, anyToken: -1, anyCharacter: -1 };
  const outcome = { result: step(tokens, characters, cursor) };
  while (outcome.result === null) outcome.result = step(tokens, characters, cursor);
  return outcome.result;
}

/** The UTF-16 index in `within` where the pattern `find` first matches at or after the UTF-16 index
 *  `start`, or -1. `find` is not empty. */
export function byteWildcardIndex(find: string, within: string, start: number): number {
  const tokens = tokensOf(find);
  const characters = charactersOf(within);
  const found = characters.find((character, index) => character.unit >= start && matchesFrom(tokens, characters, index));
  return found === undefined ? -1 : found.unit;
}
