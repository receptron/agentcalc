/**
 * The case forcing of a REGEXREPLACE replacement (`\u`, `\l`, `\U…\E`, `\L…\E`): each character to its
 * one-character form, so a character whose form is longer (ß to SS) stays as it is, as Excel keeps it.
 */

const CAPITAL_SIGMA = "Σ";
const SMALL_SIGMA = "σ";
const FINAL_SIGMA = "ς";
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

const singleCharacter = (mapped: string, original: string): string => ([...mapped].length === 1 ? mapped : original);

export const upperCharacter = (character: string): string => singleCharacter(character.toUpperCase(), character);

/** A character lowered on its own: a capital sigma with nothing after it takes the final form. */
export const lowerCharacter = (character: string): string => (character === CAPITAL_SIGMA ? FINAL_SIGMA : singleCharacter(character.toLowerCase(), character));

export const upperText = (text: string): string => [...text].map(upperCharacter).join("");

/** Text lowered as one run: a capital sigma is final unless a letter or digit follows it in the run. */
export function lowerText(text: string): string {
  const characters = [...text];
  return characters
    .map((character, index) => {
      if (character !== CAPITAL_SIGMA) return lowerCharacter(character);
      return LETTER_OR_DIGIT.test(characters[index + 1] ?? "") ? SMALL_SIGMA : FINAL_SIGMA;
    })
    .join("");
}
