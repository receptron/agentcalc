// SUBSTITUTE's instance and FIND's, SEARCH's and REPLACE's start (and FINDB, SEARCHB, REPLACEB) are read as
// Excel reads them: below 1 as written refused, from 1 up snapped to a whole number within 2^-22, then
// truncated. Expected answers are Excel's, as formulon recorded them. The generated check compares a call
// written with a near-whole or fractional position with the call written with the whole number it is read
// as; rerun one seed with TEXT_POSITION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { snappedPosition } from "../../src/engine/textPosition.ts";
import { expectAll, formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("snappedPosition", () => {
  it("snaps a value from 1 up within 2^-22 of a whole number, then truncates", () => {
    assert.equal(snappedPosition(1.9999999), 2);
    assert.equal(snappedPosition(2.0000001), 2);
    assert.equal(snappedPosition(1.99999977), 2);
    assert.equal(snappedPosition(1), 1);
    assert.equal(snappedPosition(5), 5);
  });

  it("only truncates a value farther away, and any value below 1", () => {
    assert.equal(snappedPosition(1.9999997), 1);
    assert.equal(snappedPosition(2.5), 2);
    assert.equal(snappedPosition(0.9999999), 0);
    assert.equal(snappedPosition(0.5), 0);
    assert.equal(snappedPosition(-0.9999999), -0);
    assert.equal(snappedPosition(-1.9999999), -1);
  });

  it("keeps a value that is no finite number", () => {
    assert.ok(Number.isNaN(snappedPosition(Number.NaN)));
    assert.equal(snappedPosition(Number.POSITIVE_INFINITY), Number.POSITIVE_INFINITY);
    assert.equal(snappedPosition(Number.NEGATIVE_INFINITY), Number.NEGATIVE_INFINITY);
  });
});

describe("a near-whole text position", () => {
  it("answers as Excel recorded it", () => {
    expectAll([
      ['=SUBSTITUTE("aaa","a","b",1.9999999)', "aba"],
      ['=FIND("b","abcb",2.9999999)', 4],
      ['=SEARCH("b","abcb",2.9999999)', 4],
      ['=FINDB("b","abcb",2.9999999)', 4],
      ['=SEARCHB("b","abcb",2.9999999)', 4],
      ['=REPLACE("abcdef",1.9999999,1,"x")', "axcdef"],
      ['=REPLACEB("abcdef",1.9999999,1,"x")', "axcdef"],
    ]);
  });

  it("only truncates a value just outside 2^-22, or a plain fraction", () => {
    expectAll([
      ['=SUBSTITUTE("aaa","a","b",1.9999997)', "baa"],
      ['=FIND("b","abcb",2.9999997)', 2],
      ['=SEARCHB("b","abcb",2.5)', 2],
      ['=REPLACE("abcdef",1.9999997,1,"x")', "xbcdef"],
      ['=REPLACEB("abcdef",2.5,1,"x")', "axcdef"],
    ]);
  });

  it("snaps from above as well", () => {
    expectAll([
      ['=SUBSTITUTE("aaa","a","b",2.0000001)', "aba"],
      ['=SEARCH("b","abcb",3.0000001)', 4],
      ['=REPLACE("abcdef",2.0000001,1,"x")', "axcdef"],
    ]);
  });

  it("is refused below 1 as written, near 1 included", () => {
    expectAll([
      ['=SUBSTITUTE("aaa","a","b",0.9999999)', "#VALUE!"],
      ['=FIND("b","abcb",0.9999999)', "#VALUE!"],
      ['=SEARCHB("b","abcb",0.9999999)', "#VALUE!"],
      ['=REPLACE("abcdef",0.9999999,1,"x")', "#VALUE!"],
      ['=REPLACEB("abcdef",-0.9999999,1,"x")', "#VALUE!"],
      ['=FIND("b","abcb",-1.9999999)', "#VALUE!"],
    ]);
  });
});

describe("a near-whole text position", () => {
  it("keeps the far end: past the last character, and a match on the last one", () => {
    expectAll([
      ['=FIND("b","abcb",4.9999999)', "#VALUE!"],
      ['=FIND("b","abcb",3.9999999)', 4],
      ['=SUBSTITUTE("aaa","a","b",2.9999999)', "aab"],
      ['=SUBSTITUTE("aaa","a","b",3.9999999)', "aaa"],
      ['=REPLACE("abc",3.9999999,1,"x")', "abcx"],
    ]);
  });

  it("reads a number written as text and a logical value as the number they stand for", () => {
    expectAll([
      ['=FIND("b","abcb","2.9999999")', 4],
      ['=SUBSTITUTE("aaa","a","b","1.9999999")', "aba"],
      ['=SEARCH("a","abca",TRUE)', 1],
      ['=FIND("b","abcb","x")', "#VALUE!"],
    ]);
  });

  it("leaves REPLACE's count, MID and REPT truncated, as Excel reads them", () => {
    expectAll([
      ['=REPLACE("abcdef",1,1.9999999,"x")', "xbcdef"],
      ['=MID("abcdef",1.9999999,1)', "a"],
      ['=LEN(REPT("a",2.9999999))', 2],
    ]);
  });
});

const baseSeed = Number(process.env["TEXT_POSITION_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CASES = 200;
const SNAP_NOISE = 1e-7;
const FAR_NOISE = 3e-7;
const OFFSETS = [0, SNAP_NOISE, -SNAP_NOISE, FAR_NOISE, -FAR_NOISE, 0.5, -0.5];
const LARGEST_BASE = 4;
const SNAP_TOLERANCE = 2 ** -22;
// Written apart from snappedPosition so the property does not restate the code it checks.
const wholeReadingOf = (value: number): number => {
  const nearest = Math.round(value);
  return Math.abs(value - nearest) <= SNAP_TOLERANCE ? nearest : Math.trunc(value);
};
// Calls taking one position, written as text around it.
const CALLS: ((n: string) => string)[] = [
  (n) => `=SUBSTITUTE("abababab","b","X",${n})`,
  (n) => `=FIND("b","abababab",${n})`,
  (n) => `=SEARCH("B","abababab",${n})`,
  (n) => `=FINDB("b","熊abab",${n})`,
  (n) => `=SEARCHB("?","熊abab",${n})`,
  (n) => `=REPLACE("abcdef",${n},2,"X")`,
  (n) => `=REPLACEB("熊本abc",${n},1,"X")`,
];

describe(`a generated text position (seed ${baseSeed})`, () => {
  it("answers as the whole number it is read as, and is refused below 1", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const call = pick(random, CALLS);
      const value = Math.floor(random() * LARGEST_BASE) + pick(random, OFFSETS);
      const written = call(String(value));
      const expected = value < 1 ? "#VALUE!" : formulaValue(call(String(wholeReadingOf(value))));
      assert.deepEqual(formulaValue(written), expected, `seed ${baseSeed}: ${written}`);
    });
  });
});
