// calledNames reads each run of name characters once; the generated check compares it with the pattern it replaced, a
// name then `(`, matched anywhere. Rerun with CALLED_NAMES_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calledNames } from "../../src/engine/answersAlike.ts";
import { NAME_SOURCE } from "../../src/engine/nameCharacters.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const CALL_NAME = new RegExp(String.raw`(${NAME_SOURCE})\s*\(`, "gu");
const PIECES = ["A", "b", "1", ".", "_", "(", ")", " ", ",", "税", "é", "𠮷", "\t", "+", "SUM", "RAND", "x.1", "9"];
const TRIALS = 2000;
const LONGEST = 14;
const LONG_NAME = 100_000;
const LONG_NAME_BUDGET_MS = 1000;

describe("calledNames", () => {
  it("names each call from its first letter or underscore, across spaces, and nothing else", () => {
    assert.deepEqual(calledNames("SUM(A1)+rand ()+1x.y(2)+税率(1)+𠮷(1)+A1+3.5(1)"), ["SUM", "rand", "x.y", "税率", "𠮷"]);
    assert.deepEqual(calledNames(""), []);
    assert.deepEqual(calledNames("(((A1"), []);
  });

  it("reads a long name followed by no bracket once", () => {
    const started = performance.now();
    assert.deepEqual(calledNames(`IF(TRUE,1,${"x".repeat(LONG_NAME)})`), ["IF"]);
    assert.ok(performance.now() - started < LONG_NAME_BUDGET_MS);
  });

  const seed = Number(process.env["CALLED_NAMES_SEED"] ?? Date.now() % 1_000_000);
  it(`answers as a name then a bracket matched anywhere (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: TRIALS }, () => Array.from({ length: 1 + Math.floor(random() * LONGEST) }, () => pick(random, PIECES)).join("")).forEach((text) =>
      assert.deepEqual(
        calledNames(text),
        Array.from(text.matchAll(CALL_NAME), (match) => match[1]),
        `seed ${seed}: ${JSON.stringify(text)}`,
      ),
    );
  });
});
