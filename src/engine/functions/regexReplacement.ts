/**
 * A REGEXREPLACE replacement read as Excel reads it. The `$` layer: `$n` (one or two digits), `${n}`,
 * `${name}`, `$name`, `$<name>`, `$&`, `` $` ``, `$'`, `$_` and `$$`. The backslash layer: `\1`–`\99`,
 * `\g<n>`, `\g<name>`, `\n \t \r \e \a \f \v \b`, `\x` + one or two hex digits (as in a PCRE2 pattern), `\x{H…}`, octal `\0oo` / `\ooo`, `\u \l \U \L \E`,
 * `\Q…\E`, and a backslash before any other symbol is that symbol. Anything else is an invalid token,
 * which fails only when a match is replaced, as does a group the pattern does not have.
 */

export type ReplacementToken =
  | { kind: "literal"; text: string }
  | { kind: "group"; number: number }
  | { kind: "named"; name: string }
  | { kind: "before" | "after" | "subject" | "upperNext" | "lowerNext" | "upperRun" | "lowerRun" | "caseEnd" | "invalid" };

interface Scanned {
  token: ReplacementToken;
  length: number;
}

const INVALID: ReplacementToken = { kind: "invalid" };
const DECIMAL = 10;
const OCTAL = 8;
const HEX = 16;
const GROUP_DIGITS = 2;
const OCTAL_DIGITS = 3;
const SHORT_HEX_DIGITS = 2;
const LONGEST_GROUP_NAME = 32;
const LAST_CODE_POINT = 0x10ffff;
const SURROGATES = { first: 0xd800, last: 0xdfff };

const ASCII_DIGIT = /[0-9]/;
const ASCII_LETTER = /[A-Za-z]/;
const NAME_CHARACTER = /[A-Za-z0-9_]/;
const GROUP_NAME = /^[A-Za-z0-9_]+$/;
const ALL_DIGITS = /^[0-9]+$/;
const OCTAL_DIGIT = /[0-7]/;
const HEX_DIGIT = /[0-9A-Fa-f]/;
const HEX_RUN = /^[0-9A-Fa-f]+/;
const ASCII_ALPHANUMERIC = /[A-Za-z0-9]/;

const DOLLAR_SYMBOLS: Record<string, ReplacementToken> = {
  $: { kind: "literal", text: "$" },
  "&": { kind: "group", number: 0 },
  "`": { kind: "before" },
  "'": { kind: "after" },
  _: { kind: "subject" },
};

const ESCAPED_CHARACTERS: Record<string, string> = { n: "\n", t: "\t", r: "\r", e: "\u001b", a: "\u0007", f: "\f", v: "\v", b: "\b" };

const CASE_ESCAPES: Record<string, ReplacementToken> = {
  u: { kind: "upperNext" },
  l: { kind: "lowerNext" },
  U: { kind: "upperRun" },
  L: { kind: "lowerRun" },
  E: { kind: "caseEnd" },
};

/** The tokens of `replacement`, neighbouring literal text joined into one token. */
export function parseReplacement(replacement: string): ReplacementToken[] {
  const tokens: ReplacementToken[] = [];
  const state = { index: 0 };
  while (state.index < replacement.length) {
    const scanned = scanAt(replacement, state.index);
    const last = tokens.at(-1);
    if (scanned.token.kind === "literal" && last?.kind === "literal") tokens[tokens.length - 1] = { kind: "literal", text: last.text + scanned.token.text };
    else tokens.push(scanned.token);
    state.index += scanned.length;
  }
  return tokens;
}

function scanAt(replacement: string, index: number): Scanned {
  const char = replacement[index];
  const scanned = char === "$" ? scanDollar(replacement, index + 1) : char === "\\" ? scanBackslash(replacement, index + 1) : null;
  if (scanned) return { token: scanned.token, length: scanned.length + 1 };
  const character = String.fromCodePoint(replacement.codePointAt(index) ?? 0);
  return { token: { kind: "literal", text: character }, length: character.length };
}

/** A group named or numbered by `body` (`${…}`, `$<…>`, `\g<…>`): digits a number, a word a name. */
function referenceToken(body: string): ReplacementToken {
  if (!GROUP_NAME.test(body) || body.length > LONGEST_GROUP_NAME) return INVALID;
  return ALL_DIGITS.test(body) ? { kind: "group", number: Number(body) } : { kind: "named", name: body };
}

/** `open` + a body + `close` starting at `index`: the body's reference, `numbers` false refusing a number. */
function bracketed(replacement: string, index: number, close: string, numbers: boolean): Scanned {
  const end = replacement.indexOf(close, index + 1);
  if (end < 0) return { token: INVALID, length: replacement.length - index };
  const token = referenceToken(replacement.slice(index + 1, end));
  return { token: !numbers && token.kind === "group" ? INVALID : token, length: end + 1 - index };
}

const runAt = (text: string, index: number, pattern: RegExp, longest: number): string => {
  const digits: string[] = [];
  while (digits.length < longest && pattern.test(text[index + digits.length] ?? "")) digits.push(text[index + digits.length] ?? "");
  return digits.join("");
};

/** The token after a `$` at `index`. */
function scanDollar(replacement: string, index: number): Scanned {
  const char = replacement[index] ?? "";
  if (ASCII_DIGIT.test(char)) {
    const digits = runAt(replacement, index, ASCII_DIGIT, GROUP_DIGITS);
    return { token: { kind: "group", number: Number.parseInt(digits, DECIMAL) }, length: digits.length };
  }
  if (char === "{" || char === "<") return bracketed(replacement, index, char === "{" ? "}" : ">", char === "{");
  const symbol = DOLLAR_SYMBOLS[char];
  if (symbol) return { token: symbol, length: 1 };
  if (!ASCII_LETTER.test(char)) return { token: INVALID, length: Math.min(1, char.length) };
  const name = runAt(replacement, index, NAME_CHARACTER, replacement.length);
  return { token: referenceToken(name), length: name.length };
}

/** The token after a backslash at `index`. */
function scanBackslash(replacement: string, index: number): Scanned {
  const char = replacement[index] ?? "";
  const escaped = ESCAPED_CHARACTERS[char];
  if (escaped !== undefined) return { token: { kind: "literal", text: escaped }, length: 1 };
  const caseEscape = CASE_ESCAPES[char];
  if (caseEscape) return { token: caseEscape, length: 1 };
  if (char === "Q") return quoted(replacement, index + 1);
  if (char === "x") return hexCharacter(replacement, index + 1);
  if (char === "g") return replacement[index + 1] === "<" ? shifted(bracketed(replacement, index + 1, ">", true)) : { token: INVALID, length: 1 };
  if (ASCII_DIGIT.test(char)) return numberEscape(replacement, index);
  if (char === "" || ASCII_ALPHANUMERIC.test(char)) return { token: INVALID, length: char.length };
  const symbol = String.fromCodePoint(replacement.codePointAt(index) ?? 0);
  return { token: { kind: "literal", text: symbol }, length: symbol.length };
}

const shifted = (scanned: Scanned): Scanned => ({ token: scanned.token, length: scanned.length + 1 });

/** `\Q` text up to `\E` (or the end), written as it is. */
function quoted(replacement: string, index: number): Scanned {
  const end = replacement.indexOf("\\E", index);
  const text = replacement.slice(index, end < 0 ? undefined : end);
  return { token: { kind: "literal", text }, length: 1 + text.length + (end < 0 ? 0 : 2) };
}

const codePointToken = (codePoint: number): ReplacementToken =>
  codePoint > LAST_CODE_POINT || (codePoint >= SURROGATES.first && codePoint <= SURROGATES.last)
    ? INVALID
    : { kind: "literal", text: String.fromCodePoint(codePoint) };

/** `\x` + up to two hex digits, or `\x{…}`. */
function hexCharacter(replacement: string, index: number): Scanned {
  if (replacement[index] !== "{") {
    const digits = runAt(replacement, index, HEX_DIGIT, SHORT_HEX_DIGITS);
    return { token: digits ? codePointToken(Number.parseInt(digits, HEX)) : INVALID, length: 1 + digits.length };
  }
  const digits = HEX_RUN.exec(replacement.slice(index + 1))?.[0] ?? "";
  if (!digits || replacement[index + 1 + digits.length] !== "}") return { token: INVALID, length: 1 };
  return { token: codePointToken(Number.parseInt(digits, HEX)), length: 1 + digits.length + 2 };
}

/** A backslash and digits at `index`: octal for `\0oo` or three octal digits, else a group of one or two digits. */
function numberEscape(replacement: string, index: number): Scanned {
  const octal = runAt(replacement, index, OCTAL_DIGIT, OCTAL_DIGITS);
  if (replacement[index] === "0" || octal.length === OCTAL_DIGITS) {
    // `\0` alone is not a character: Excel refuses it.
    return { token: octal.length < 2 ? INVALID : codePointToken(Number.parseInt(octal, OCTAL)), length: Math.max(octal.length, 1) };
  }
  const digits = runAt(replacement, index, ASCII_DIGIT, GROUP_DIGITS);
  return { token: { kind: "group", number: Number.parseInt(digits, DECIMAL) }, length: digits.length };
}
