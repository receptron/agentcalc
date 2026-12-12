/**
 * The name an unresolved formula reports in its #NAME? message.
 *
 * By the time the leftover check runs, `^` has been written as power calls, so the first name in the
 * text could be one the engine wrote, not the user. The name reported is the first one outside the
 * engine's own calls and number exponents; only when nothing else is left (a typed `__pow(2)(3)`) is one of those reported.
 */

import { maskStringLiterals } from "./expressionText";
import { withoutJoinCalls } from "./joinOperator";
import { NAME_CHARACTERS, NAME_SOURCE } from "./nameCharacters";
import { withoutPowerCalls } from "./powerOperator";

const ANY_NAME = new RegExp(NAME_SOURCE, "u");
// A number standing alone (not the tail of a name such as `ABC1E2`) followed by `e`/`E`, a sign and a digit.
const EXPONENT_MARKER = new RegExp(String.raw`(?<![${NAME_CHARACTERS}])(\d+\.?\d*|\.\d+)[eE][+-]?(?=\d)`, "gu");

/** `text` with each number's exponent marker taken out (`1e5` → `15`), so the marker is not read as a name. */
const withoutExponents = (text: string): string => text.replace(EXPONENT_MARKER, "$1");

/** The first name left in `expr` outside string literals, preferring one the user wrote; undefined when none is left.
 *  Whether a name is left is read as any name-like run, so only which name is reported depends on the preference. */
export function unresolvedName(expr: string): string | undefined {
  const masked = maskStringLiterals(expr);
  return ANY_NAME.exec(withoutExponents(withoutJoinCalls(withoutPowerCalls(masked))))?.[0] ?? ANY_NAME.exec(masked)?.[0];
}
