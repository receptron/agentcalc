/**
 * The digits of other scripts Excel's VALUE and NUMBERVALUE read as digits: Arabic-Indic and Thai
 * from zero, Ethiopic from one. N'Ko and the rest stay as they are (`߁߂߃` is no number). Pure.
 */

const DIGIT_RUNS: readonly { first: number; value: number; count: number }[] = [
  { first: 0x0660, value: 0, count: 10 },
  { first: 0x0e50, value: 0, count: 10 },
  { first: 0x1369, value: 1, count: 9 },
];

/** One character as an ASCII digit when it is a digit of the scripts above, else itself. */
function asciiDigit(character: string): string {
  const codePoint = character.codePointAt(0) ?? 0;
  const run = DIGIT_RUNS.find(({ first, count }) => codePoint >= first && codePoint < first + count);
  return run === undefined ? character : String(run.value + codePoint - run.first);
}

/** `text` with other scripts' digits as ASCII digits, nothing else changed. */
export const asciiDigits = (text: string): string => Array.from(text, asciiDigit).join("");
