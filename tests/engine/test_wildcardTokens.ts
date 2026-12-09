// How `~` reads in a wildcard pattern: SEARCH's `~` makes any next character literal and is nothing at the
// end; a criteria's `~` escapes only `*` and `?`. Expected answers are Excel's, as formulon and IronCalc's
// workbooks recorded them (tests/engine/fixtures/tilde-escapes-excel.json). The generated part checks
// COUNTIF, MATCH and SEARCH over ASCII patterns against a matcher written out character by character.
// Rerun with TILDE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { searchesNothing, wildcardTokens, type WildcardReading } from "../../src/engine/wildcardTokens.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const written = (pattern: string, reading: WildcardReading): string[] =>
  wildcardTokens(pattern, reading).map(({ text, isWildcard }) => (isWildcard ? `{${text}}` : text));

describe("SEARCH's reading of ~", () => {
  it("makes any next character literal", () => {
    assert.deepEqual(written("~*~?~~~d", "search"), ["*", "?", "~", "d"]);
    assert.deepEqual(written("a*b?", "search"), ["a", "{*}", "b", "{?}"]);
  });

  it("reads a ~ ending the pattern as nothing, and an empty pattern as no tokens", () => {
    assert.deepEqual(written("~", "search"), []);
    assert.deepEqual(written("a~", "search"), ["a"]);
    assert.deepEqual(written("~~~", "search"), ["~"]);
    assert.deepEqual(written("", "search"), []);
  });
});

describe("a criteria's reading of ~", () => {
  it("escapes only * and ?", () => {
    assert.deepEqual(written("~*~?", "criteria"), ["*", "?"]);
    assert.deepEqual(written("a*b?", "criteria"), ["a", "{*}", "b", "{?}"]);
  });

  it("keeps any other ~ as itself, a ~ ending the pattern included", () => {
    assert.deepEqual(written("~~", "criteria"), ["~", "~"]);
    assert.deepEqual(written("~d", "criteria"), ["~", "d"]);
    assert.deepEqual(written("a~~*", "criteria"), ["a", "~", "*"]);
    assert.deepEqual(written("~", "criteria"), ["~"]);
  });

  it("reads a surrogate pair as one token in both readings", () => {
    assert.deepEqual(written("~😀", "search"), ["😀"]);
    assert.deepEqual(written("~😀", "criteria"), ["~", "😀"]);
  });
});

describe("a SEARCH pattern reading as nothing", () => {
  it("is an empty pattern or a lone ~, and nothing else", () => {
    ["", "~"].forEach((pattern) => assert.equal(searchesNothing(pattern), true, pattern));
    ["~~", "~~~", "a~", "~*", "*", "?", " "].forEach((pattern) => assert.equal(searchesNothing(pattern), false, pattern));
  });

  it("matches where the search starts, up to just past the end, as an empty pattern does", () => {
    ["SEARCH", "SEARCHB"].forEach((name) => {
      assert.equal(formulaValue(`=${name}("~","")`), 1, name);
      assert.equal(formulaValue(`=${name}("~","Hello",6)`), 6, name);
      assert.equal(formulaValue(`=${name}("~","Hello",7)`), "#VALUE!", name);
      assert.equal(formulaValue(`=${name}("~~","Hello",6)`), "#VALUE!", name);
    });
    assert.equal(formulaValue('=FIND("~","Hello",6)'), "#VALUE!");
  });
});

describe("the functions", () => {
  it("count and look up ~~ as two tildes, and search it as one", () => {
    assert.equal(formulaValue('=COUNTIF({"~";"~~";"a"},"~~")'), 1);
    assert.equal(formulaValue('=MATCH("~~",{"~";"~~"},0)'), 2);
    assert.equal(formulaValue('=SEARCH("~~","a~~")'), 2);
    assert.equal(formulaValue('=SEARCHB("~d","My dear")'), 4);
    assert.equal(formulaValue('=FIND("~d","x~d")'), 2);
  });
});

describe("recorded Excel answers", () => {
  recordedCases("tilde-escapes-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}`, () => assertRecordedCase(recorded));
  });
});

interface Piece {
  text: string;
  wild: boolean;
}

/** The pattern read character by character, as the issue states each reading. */
function referencePieces(pattern: string, reading: WildcardReading): Piece[] {
  const pieces: Piece[] = [];
  const chars = Array.from(pattern);
  const at = { index: 0 };
  while (at.index < chars.length) {
    const char = chars[at.index] ?? "";
    const next = chars[at.index + 1];
    const escapes = char === "~" && (reading === "search" || next === "*" || next === "?");
    if (escapes && next !== undefined) pieces.push({ text: next, wild: false });
    else if (!escapes) pieces.push({ text: char, wild: char === "*" || char === "?" });
    at.index += escapes ? 2 : 1;
  }
  return pieces;
}

/** Whether the pieces match `text` from `start` to its end (`whole`) or anywhere after (`!whole`). */
function piecesMatch(pieces: readonly Piece[], text: string, whole: boolean): boolean {
  const from = (piece: number, char: number): boolean => {
    const current = pieces[piece];
    if (current === undefined) return !whole || char === text.length;
    if (current.wild && current.text === "*") return Array.from({ length: text.length - char + 1 }, (_, skip) => from(piece + 1, char + skip)).some(Boolean);
    const fits = char < text.length && (current.wild || current.text.toLowerCase() === (text[char] ?? "").toLowerCase());
    return fits && from(piece + 1, char + 1);
  };
  return from(0, 0);
}

const referenceSearch = (pattern: string, text: string): number | string => {
  const pieces = referencePieces(pattern, "search");
  const start = Array.from({ length: text.length + 1 }, (_, index) => index).find((index) => piecesMatch(pieces, text.slice(index), false));
  return start === undefined ? "#VALUE!" : start + 1;
};

const SEED = Number(process.env["TILDE_SEED"] ?? 1005);
const CASES = 300;
const PATTERN_CHARS = ["a", "b", "~", "~", "*", "?", "D"];
const TEXT_CHARS = ["a", "b", "~", "*", "?", "d"];
const MAX_PATTERN = 5;
const MAX_TEXT = 5;
const textOf = (random: Random, chars: readonly string[], most: number): string =>
  Array.from({ length: Math.floor(random() * most) }, () => pick(random, chars)).join("");
const quoted = (text: string): string => `"${text.replaceAll('"', '""')}"`;

describe(`generated patterns (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  Array.from({ length: CASES }, () => ({
    pattern: textOf(random, PATTERN_CHARS, MAX_PATTERN) || "~",
    text: textOf(random, TEXT_CHARS, MAX_TEXT) || "a",
  })).forEach(({ pattern, text }) => {
    it(`${pattern} against ${text}`, () => {
      const counted = piecesMatch(referencePieces(pattern, "criteria"), text, true) ? 1 : 0;
      assert.equal(formulaValue(`=COUNTIF({${quoted(text)}},${quoted(pattern)})`), counted, "COUNTIF");
      assert.equal(formulaValue(`=IFERROR(MATCH(${quoted(pattern)},{${quoted(text)}},0),0)`), counted, "MATCH");
      assert.equal(formulaValue(`=IFERROR(SEARCH(${quoted(pattern)},${quoted(text)}),"#VALUE!")`), referenceSearch(pattern, text), "SEARCH");
    });
  });
});
