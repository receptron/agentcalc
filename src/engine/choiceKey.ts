import { readAheadKey } from "./readAheadValues";

const CHOICE = "CHOICE";
const SEPARATOR = "\u0000";
const PLACE = /^\d+$/;

/** The key a decision keeps a call operand under for its choice taken element by element: the choice as written, the
 *  operand's place in it and its text (decidingOperands.ts). */
export const choiceKey = (choice: string, place: number, text: string): string => readAheadKey(CHOICE, [choice, String(place), text], 0);

/** The choice, place and operand text `key` was made of by `choiceKey`; null for any other key. */
export function choiceKeyParts(key: string): { choice: string; place: number; text: string } | null {
  const [head, at, choice, place, text, ...rest] = key.split(SEPARATOR);
  const isChoiceKey = head === CHOICE && at === "0" && rest.length === 0 && PLACE.test(place ?? "");
  return isChoiceKey && choice !== undefined && text !== undefined ? { choice, place: Number(place), text } : null;
}
