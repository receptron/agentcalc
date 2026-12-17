/** `characterBeforeSpaces` reads back from a position alone: the whole character before it once whitespace is passed
 *  over, as the text up to there with its trailing whitespace trimmed ends. Rerun with CHARACTER_BEFORE_SEED=<seed>. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { characterBefore, characterBeforeSpaces, endBeforeSpaces } from "../../src/engine/nameCharacters.ts";
import { inlineLambdaCalls, unbracketCalledLambdas } from "../../src/engine/nameBinding.ts";
import { forTrials, pick } from "./seededRandom.ts";

const SEED = Number(process.env["CHARACTER_BEFORE_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 3000;
const LONGEST_TEXT = 12;

/** Pieces a text is built from: name characters of several scripts, a surrogate pair and lone halves, the characters
 *  a call's bracket may follow, and whitespace of several kinds. */
const PIECES = [
  "a",
  "_",
  ".",
  "1",
  "$",
  "!",
  "'",
  '"',
  ")",
  "]",
  "(",
  ",",
  "+",
  " ",
  "\t",
  "\n",
  "\u00a0",
  "\u3000",
  "\ufeff",
  "\u2028",
  "\u200b",
  "税",
  "é",
  "𠮷",
  "😀",
  "\ud800",
  "\udc00",
  "٣",
  "#",
];

/** What the text before `at` ends with once its trailing whitespace is trimmed: the reading this function replaces. */
const trimmedEnding = (text: string, at: number): string => {
  const trimmed = text.slice(0, at).replace(/\s+$/, "");
  return characterBefore(trimmed, trimmed.length);
};

describe(`characterBeforeSpaces (seed ${SEED})`, () => {
  it("answers, at every position of generated text, what the trimmed text before it ends with", () => {
    forTrials(SEED, TRIALS, (random) => {
      const text = Array.from({ length: Math.floor(random() * LONGEST_TEXT) }, () => pick(random, PIECES)).join("");
      Array.from({ length: text.length + 1 }, (_, at) => at).forEach((at) => {
        assert.equal(characterBeforeSpaces(text, at), trimmedEnding(text, at), `${JSON.stringify(text)} at ${at}`);
        assert.equal(endBeforeSpaces(text, at), text.slice(0, at).trimEnd().length, `${JSON.stringify(text)} at ${at}`);
      });
    });
  });
  it("answers the whole pair before a surrogate pair, and nothing at the start or after whitespace alone", () => {
    assert.equal(characterBeforeSpaces("𠮷 \t(", 4), "𠮷");
    assert.equal(characterBeforeSpaces("  (", 2), "");
    assert.equal(characterBeforeSpaces("(", 0), "");
  });
});

describe("a bracketed LAMBDA is unbracketed only where the bracket groups", () => {
  it("unbrackets after an operator, a comma or the start, and not after a name, a quote or a closing bracket", () => {
    assert.equal(unbracketCalledLambdas("1+ (LAMBDA(x,x))(2)"), "1+ LAMBDA(x,x)(2)");
    assert.equal(unbracketCalledLambdas("(LAMBDA(x,x))(2)"), "LAMBDA(x,x)(2)");
    assert.equal(unbracketCalledLambdas("F \u3000(LAMBDA(x,x))(2)"), "F \u3000(LAMBDA(x,x))(2)");
    assert.equal(unbracketCalledLambdas("税(LAMBDA(x,x))(2)"), "税(LAMBDA(x,x))(2)");
    assert.equal(unbracketCalledLambdas("A1)(LAMBDA(x,x))(2)"), "A1)(LAMBDA(x,x))(2)");
    assert.equal(unbracketCalledLambdas("1, (LAMBDA(x,x))(2)"), "1, LAMBDA(x,x)(2)");
    assert.equal(unbracketCalledLambdas('"q" (LAMBDA(x,x))(2)'), '"q" (LAMBDA(x,x))(2)');
    assert.equal(unbracketCalledLambdas("'q'(LAMBDA(x,x))(2)"), "'q'(LAMBDA(x,x))(2)");
    assert.equal(unbracketCalledLambdas("a$ (LAMBDA(x,x))(2)"), "a$ (LAMBDA(x,x))(2)");
    assert.equal(unbracketCalledLambdas("A1:B2](LAMBDA(x,x))(2)"), "A1:B2](LAMBDA(x,x))(2)");
  });
  it("inlines a formula of many LAMBDAs, uncalled, as written", () => {
    const many = Array.from({ length: 20_000 }, () => "LAMBDA(1)").join("+");
    assert.equal(inlineLambdaCalls(many), many);
  });
});
