// Parentheses wrapping a whole expression, apart from condition.ts so its readers need not import the comparison grammar.

/** The positions of `text` outside any quoted string, skipping the quote
 *  characters themselves and backslash-escaped characters inside a quote. */
export function* unquotedIndices(text: string): Generator<number> {
  let quote: string | null = null;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quote !== null) {
      if (char === "\\")
        index++; // skip the escaped character
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    yield index;
  }
}

/** Remove parentheses that wrap the WHOLE expression, repeatedly. `(1>0)` is
 *  the same condition as `1>0`, but `(A)=(B)` is not `A)=(B` — the leading `(`
 *  closes before the end, so it wraps only its own operand and must stay.
 *  Unbalanced input is left untouched rather than guessed at. */
export function stripOuterParens(condition: string): string {
  let text = condition.trim();
  while (text.startsWith("(") && text.endsWith(")")) {
    let depth = 0;
    let wrapsAll = true;
    for (const index of unquotedIndices(text)) {
      const char = text[index];
      if (char === "(") depth++;
      else if (char === ")") {
        depth--;
        // Back to zero before the end means this `(` closed early.
        if (depth === 0 && index < text.length - 1) {
          wrapsAll = false;
          break;
        }
        if (depth < 0) return text; // unbalanced
      }
    }
    if (!wrapsAll || depth !== 0) return text;
    text = text.slice(1, -1).trim();
  }
  return text;
}
