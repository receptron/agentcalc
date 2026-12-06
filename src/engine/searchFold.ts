/**
 * Text as SEARCH and SEARCHB compare it: each character folded as a lookup folds it (case, width,
 * hiragana against katakana, compatibility forms; textFold.ts), keeping where each folded unit came
 * from so a match is answered at its place in the written text (`SEARCH("c","ＡＢＣ")` is 3). A
 * character the fold would drop, a control, is kept. Pure.
 */
import { characterFold } from "./textFold";

export interface FoldedText {
  /** The text with each character folded. */
  readonly folded: string;
  /** For each UTF-16 unit of `folded`, and one past its end, the unit of the written text it starts at. */
  readonly origins: readonly number[];
}

interface Builder {
  readonly pieces: string[];
  readonly origins: number[];
  unit: number;
}

function addCharacter(builder: Builder, character: string): void {
  const folded = characterFold(character) || character;
  builder.pieces.push(folded);
  Array.from({ length: folded.length }).forEach(() => builder.origins.push(builder.unit));
  builder.unit += character.length;
}

/** The text folded character by character, and where each folded unit stands in the text. */
export function searchFolded(text: string): FoldedText {
  const builder: Builder = { pieces: [], origins: [], unit: 0 };
  Array.from(text).forEach((character) => addCharacter(builder, character));
  return { folded: builder.pieces.join(""), origins: [...builder.origins, text.length] };
}

/** The text folded as `searchFolded` folds it, without the positions. */
export const searchFoldedText = (text: string): string => searchFolded(text).folded;

/** The first folded unit at or after the written unit `start`. */
export const foldedIndexOf = (origins: readonly number[], start: number): number => {
  const index = origins.findIndex((origin) => origin >= start);
  return index === -1 ? origins.length - 1 : index;
};
