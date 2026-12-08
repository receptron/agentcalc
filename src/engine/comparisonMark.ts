/**
 * Which characters of a formula take part in a comparison operator. `=` `<` `>` always do; `!` does
 * only as the start of `!=`, which is no Excel operator and is told apart so it can be refused. Any
 * other `!` separates a sheet from its cell (`Data!A1`, `'My Sheet'!A1`) or ends an error literal
 * (`#REF!`), and counting it made every comparison over another sheet's cell no comparison at all.
 */

const ALWAYS_COMPARISON = "=<>";

/** Whether the character at `index` of `expr` belongs to a comparison operator. */
export function isComparisonMarkAt(expr: string, index: number): boolean {
  const char = expr[index];
  if (char === undefined) return false;
  if (ALWAYS_COMPARISON.includes(char)) return true;
  return char === "!" && expr[index + 1] === "=";
}
