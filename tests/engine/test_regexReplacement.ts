// The REGEXREPLACE replacement rules on their own: the tokens a replacement is read as, what they write
// for one match, and the case forcing. Rerun a generated case with REGEX_REPLACEMENT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseReplacement, type ReplacementToken } from "../../src/engine/functions/regexReplacement.ts";
import { expandReplacement } from "../../src/engine/functions/regexReplacementExpansion.ts";
import { lowerCharacter, lowerText, upperCharacter, upperText } from "../../src/engine/functions/regexReplacementCase.ts";
import { seededRandom } from "./seededRandom.ts";

const literal = (text: string): ReplacementToken => ({ kind: "literal", text });
const group = (number: number): ReplacementToken => ({ kind: "group", number });
const named = (name: string): ReplacementToken => ({ kind: "named", name });

/** `replacement` written for the first match of `pattern` in `subject`. */
function expanded(replacement: string, pattern: RegExp, subject: string): string | null {
  const match = pattern.exec(subject);
  assert.ok(match, `${pattern} in ${subject}`);
  return expandReplacement(parseReplacement(replacement), { subject, match });
}

describe("parseReplacement", () => {
  it("reads the $ tokens", () => {
    assert.deepEqual(parseReplacement("$1$12$123"), [group(1), group(12), group(12), literal("3")]);
    assert.deepEqual(parseReplacement("${10}${w}$<w>$w_1"), [group(10), named("w"), named("w"), named("w_1")]);
    assert.deepEqual(parseReplacement("$&$`$'$_x$$"), [group(0), { kind: "before" }, { kind: "after" }, { kind: "subject" }, literal("x$")]);
  });

  it("reads the backslash tokens", () => {
    assert.deepEqual(parseReplacement("\\1\\10\\g<2>\\g<w>"), [group(1), group(10), group(2), named("w")]);
    assert.deepEqual(parseReplacement("\\n\\t\\x41\\x{1F600}\\101\\00\\\\\\$\\&\\."), [literal("\n\tA😀A\u0000\\$&.")]);
    assert.deepEqual(parseReplacement("\\x4|\\xFG"), [literal("\u0004|\u000fG")]);
    assert.deepEqual(
      parseReplacement("\\u\\l\\U\\L\\E"),
      ["upperNext", "lowerNext", "upperRun", "lowerRun", "caseEnd"].map((kind) => ({ kind })),
    );
    assert.deepEqual(parseReplacement("\\Q$1\\E$1\\Q\\x"), [literal("$1"), group(1), literal("\\x")]);
  });

  it("joins neighbouring literal text and keeps a character outside the BMP whole", () => {
    assert.deepEqual(parseReplacement(""), []);
    assert.deepEqual(parseReplacement("a😀b"), [literal("a😀b")]);
    assert.deepEqual(parseReplacement("\\😀"), [literal("😀")]);
  });

  it("reads what Excel refuses as an invalid token", () => {
    [
      "$",
      "x$",
      "$+",
      "$é",
      "$<1>",
      "${}",
      "${a-b}",
      "${1",
      `\${${"a".repeat(33)}}`,
      "\\",
      "x\\",
      "\\0",
      "\\08",
      "\\q",
      "\\g1",
      "\\g<1",
      "\\k<g>",
      "\\x",
      "\\xg",
      "\\x{}",
      "\\x{41",
      "\\x{D800}",
      "\\x{110000}",
    ].forEach((replacement) =>
      assert.ok(
        parseReplacement(replacement).some((token) => token.kind === "invalid"),
        replacement,
      ),
    );
  });
});

describe("expandReplacement", () => {
  it("writes groups, names, the text around the match and the whole text", () => {
    assert.equal(expanded("[$2|$1]", /(a)|(b)/u, "b"), "[b|]");
    assert.equal(expanded("${w}\\g<w>$<w>", /(?<w>b)/u, "abc"), "bbb");
    assert.equal(expanded("$`|$'|$_|$&", /b/u, "abc"), "a|c|abc|b");
  });

  it("is null for an invalid token or a group the pattern does not have", () => {
    assert.equal(expanded("$2", /(b)/u, "abc"), null);
    assert.equal(expanded("$v", /(?<w>b)/u, "abc"), null);
    assert.equal(expanded("${w}", /(b)/u, "abc"), null);
    assert.equal(expanded("ok$", /b/u, "abc"), null);
  });

  it("forces case on the next character or a run, wherever the text comes from", () => {
    assert.equal(expanded("\\u$1", /(bc)/u, "bc"), "Bc");
    assert.equal(expanded("\\u$2x", /(b)|(c)/u, "b"), "X");
    assert.equal(expanded("\\U$1-\\E$1", /(b)/u, "b"), "B-b");
    assert.equal(expanded("\\L$1\\u$1", /(AB)/u, "AB"), "abAb");
    assert.equal(expanded("\\Lx\\U$1", /(b)/u, "b"), "xB");
  });
});

describe("case forcing", () => {
  it("changes a character to its one-character form only", () => {
    assert.deepEqual(["a", "é", "ǆ", "ǅ", "ı", "ß", "1", ""].map(upperCharacter), ["A", "É", "Ǆ", "Ǆ", "I", "ß", "1", ""]);
    assert.deepEqual(["A", "Ǳ", "ǲ", "Σ", "İ", "1"].map(lowerCharacter), ["a", "ǳ", "ǳ", "ς", "İ", "1"]);
    assert.equal(upperText("straße ﬀ"), "STRAßE ﬀ");
  });

  it("lowers a capital sigma to the final form unless a letter or digit follows it", () => {
    assert.deepEqual(["Σ", "ΑΣ", "ΣΑ", "ΑΣΑ", "ΑΣ Β", "Σ1", ""].map(lowerText), ["ς", "ας", "σα", "ασα", "ας β", "σ1", ""]);
  });
});

const baseSeed = Number(process.env["REGEX_REPLACEMENT_SEED"] ?? Date.now() % 1_000_000);
const CASES = 500;
const LONGEST = 8;
const ALPHABET = "ab1$\\{}<>&'`_gxQEuUlL0";
const randomReplacement = (random: () => number): string =>
  Array.from({ length: Math.floor(random() * LONGEST) }, () => ALPHABET[Math.floor(random() * ALPHABET.length)] ?? "a").join("");

describe(`for generated replacements (seed ${baseSeed})`, () => {
  it("text without $ or a backslash writes itself", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const text = randomReplacement(random).replace(/[$\\]/g, "");
      assert.equal(expanded(text, /b/u, "abc"), text, `seed ${baseSeed}: ${text}`);
    });
  });

  it("any text is read without throwing, and writes text or null", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const replacement = randomReplacement(random);
      const written = expanded(replacement, /(?<g>b)(x)?/u, "abc");
      assert.ok(written === null || typeof written === "string", `seed ${baseSeed}: ${replacement}`);
    });
  });

  it("every symbol escaped with a backslash writes the text as it is", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: CASES }).forEach(() => {
      const text = randomReplacement(random).replace(/[A-Za-z0-9]/g, "");
      const escaped = [...text].map((character) => `\\${character}`).join("");
      assert.equal(expanded(escaped, /b/u, "abc"), text, `seed ${baseSeed}: ${escaped}`);
    });
  });
});
