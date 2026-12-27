import { adjacentCallParts } from "./writtenReferenceChoice";

/** A number, logical value or text written out, and nothing else. */
export const WRITTEN_LITERAL = /^(?:[-+]?(?:\d+\.?\d*|\.\d+)(?:E[-+]?\d+)?|TRUE|FALSE|"(?:[^"]|"")*")$/i;

/** The places of the arguments deciding a call to `name` with `argCount` arguments; none for a function that chooses none. */
export type DecidingPlaces = (name: string, argCount: number) => readonly number[];

/** Whether `text` is one choosing call, name and parenthesis adjacent, each of whose deciding arguments is a number, logical
 *  value or text written out: deciding it calls nothing, so it is decided alike however often it is. */
export function isLiterallyDecidedChoice(text: string, decidingPlaces: DecidingPlaces): boolean {
  const call = adjacentCallParts(text);
  if (call === null) return false;
  const places = decidingPlaces(call.name, call.args.length).filter((at) => at < call.args.length);
  return places.length > 0 && places.every((at) => WRITTEN_LITERAL.test((call.args[at] ?? "").trim()));
}
