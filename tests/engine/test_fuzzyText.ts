// FUZZYSCORE and FUZZYLOOKUP: the measures both ways, the arguments on a sheet, the work bound, and
// properties that hold for any texts. rapidfuzz's own answers are in test_fuzzyTextReference.ts. Rerun a
// generated case with FUZZY_TEXT_SEED=<seed>.
//
// Hand-checked values, from rapidfuzz 3.14.7:
//   uv run --with rapidfuzz python -c "from rapidfuzz.distance import Levenshtein as L, JaroWinkler as J;
//     print(L.normalized_similarity('jon smith','john smith'), J.similarity('jon smith','john smith'),
//           J.similarity('MARTHA','MARHTA'), L.normalized_similarity('東京都','東京'), L.normalized_similarity('𠮷野','吉野'))"
// prints 0.9 0.9733333333333334 0.9611111111111111 0.6666666666666667 0.5.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  bestMatch,
  codePoints,
  FUZZY_METHODS,
  isFuzzyMethod,
  jaroSimilarity,
  jaroWinklerSimilarity,
  levenshteinDistance,
  levenshteinSimilarity,
  MAX_COMPARED_PAIRS,
} from "../../src/engine/functions/fuzzy-text-math.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const TOLERANCE = 1e-12;
const near = (actual: unknown, expected: number): void =>
  assert.ok(typeof actual === "number" && Math.abs(actual - expected) <= TOLERANCE, `${String(actual)} against ${expected}`);

const lev = (a: string, b: string): number => levenshteinSimilarity(codePoints(a), codePoints(b));
const jw = (a: string, b: string): number => jaroWinklerSimilarity(codePoints(a), codePoints(b));

describe("the measures", () => {
  it("answer rapidfuzz's values for the issue's names, the textbook pair and Japanese", () => {
    near(lev("jon smith", "john smith"), 0.9);
    near(jw("jon smith", "john smith"), 0.9733333333333334);
    near(jw("MARTHA", "MARHTA"), 0.9611111111111111);
    near(lev("東京都", "東京"), 0.6666666666666667);
  });

  it("count a character outside the BMP once", () => {
    assert.deepEqual(codePoints("𠮷野"), [0x20bb7, 0x91ce]);
    assert.equal(levenshteinDistance(codePoints("𠮷野"), codePoints("吉野")), 1);
    near(lev("𠮷野", "吉野"), 0.5);
  });

  it("are 1 for the same text, empty included, and 0 against empty text", () => {
    ["", "a", "東京", "Jon"].forEach((text) => {
      near(lev(text, text), 1);
      near(jw(text, text), 1);
    });
    near(lev("abc", ""), 0);
    near(jw("abc", ""), 0);
    near(jaroSimilarity([], codePoints("a")), 0);
  });

  it("add the Winkler prefix only above 0.7, over at most 4 characters", () => {
    const [a, b] = [codePoints("abcdefgh"), codePoints("abcdefgz")];
    const jaro = jaroSimilarity(a, b);
    near(jaroWinklerSimilarity(a, b), jaro + 4 * 0.1 * (1 - jaro));
    const [c, d] = [codePoints("ab"), codePoints("ba")];
    near(jaroWinklerSimilarity(c, d), jaroSimilarity(c, d));
  });

  it("know only levenshtein and jaro-winkler", () => {
    assert.deepEqual(FUZZY_METHODS, ["levenshtein", "jaro-winkler"]);
    assert.ok(isFuzzyMethod("jaro-winkler") && !isFuzzyMethod("Jaro-Winkler") && !isFuzzyMethod("jaro") && !isFuzzyMethod(""));
  });
});

describe("bestMatch", () => {
  const candidates = ["jane doe", "john smith", "jon smyth", "john smith"].map(codePoints);

  it("answers the first best candidate at or above the threshold, as rapidfuzz extractOne", () => {
    assert.deepEqual(bestMatch({ query: codePoints("jon smith"), candidates, threshold: 0.8, method: "levenshtein" }), { index: 1, score: 0.9 });
    assert.equal(bestMatch({ query: codePoints("zzz"), candidates, threshold: 0.8, method: "levenshtein" }), null);
    assert.deepEqual(bestMatch({ query: codePoints("john smith"), candidates, threshold: 1, method: "jaro-winkler" }), { index: 1, score: 1 });
  });

  it("passes over a candidate that takes no part", () => {
    assert.deepEqual(bestMatch({ query: codePoints("ab"), candidates: [null, codePoints("ab")], threshold: 0, method: "levenshtein" }), { index: 1, score: 1 });
  });

  it("is too large past the work bound, a candidate too far apart in length left out of the weight", () => {
    const long = codePoints("a".repeat(Math.ceil(Math.sqrt(MAX_COMPARED_PAIRS)) + 1));
    assert.equal(bestMatch({ query: long, candidates: [long], threshold: 0.5, method: "levenshtein" }), "too large");
    assert.equal(bestMatch({ query: long, candidates: [long], threshold: 0.5, method: "jaro-winkler" }), "too large");
    assert.equal(bestMatch({ query: long, candidates: [codePoints("a")], threshold: 0.5, method: "levenshtein" }), null);
  });
});

describe("FUZZYSCORE on a sheet", () => {
  it("ignores case unless match_case is TRUE", () => {
    near(spilledBeside('=FUZZYSCORE("Jon Smith","john smith")', [[""]]).flat()[0], 0.9);
    near(spilledBeside('=FUZZYSCORE("Jon Smith","john smith",,TRUE)', [[""]]).flat()[0], 0.7);
    near(spilledBeside('=FUZZYSCORE("Jon Smith","john smith","JARO-WINKLER")', [[""]]).flat()[0], 0.9733333333333334);
  });

  it("scores each cell of a range, and reads a number as its text", () => {
    const answers = spilledBeside('=FUZZYSCORE(A1:A3,"abc")', [["abc"], ["abd"], [123]]).flat();
    [1, 2 / 3, 0].forEach((expected, at) => near(answers[at], expected));
    near(spilledBeside('=FUZZYSCORE(A1,"123")', [[123]]).flat()[0], 1);
  });

  it("is #VALUE! for an unknown method, an argument's error its own, #NUM! past the work bound", () => {
    assert.deepEqual(spilledBeside('=FUZZYSCORE("a","b","soundex")', [[""]]), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside('=FUZZYSCORE(NA(),"b")', [[""]]), [["#N/A"]]);
    assert.deepEqual(spilledBeside('=FUZZYSCORE("a","b",,1/0)', [[""]]), [["#DIV/0!"]]);
    assert.deepEqual(spilledBeside('=FUZZYSCORE(REPT("a",8000),REPT("b",8000))', [[""]]), [["#NUM!"]]);
  });
});

const VENDORS = [["Acme Corp", "V1"], ["Globex Inc", "V2"], [""], ["#N/A"], ["東京商事", "V5"]];

describe("FUZZYLOOKUP on a sheet", () => {
  const rows = VENDORS.map(([name = "", id = ""]) => [name === "#N/A" ? "=NA()" : name, id]);

  it("returns the nearest text, or the return array's cell beside it", () => {
    assert.deepEqual(spilledBeside('=FUZZYLOOKUP("acme corp.",A1:A5)', rows), [["Acme Corp"]]);
    assert.deepEqual(spilledBeside('=FUZZYLOOKUP("Globex, Inc",A1:A5,B1:B5)', rows), [["V2"]]);
    assert.deepEqual(spilledBeside('=FUZZYLOOKUP("東京商事株式会社",A1:A5,B1:B5,0.5)', rows), [["V5"]]);
  });

  it("is #N/A when nothing reaches the threshold, a blank, empty text or error cell never matching", () => {
    assert.deepEqual(spilledBeside('=FUZZYLOOKUP("Initech",A1:A5)', rows), [["#N/A"]]);
    assert.deepEqual(spilledBeside('=FUZZYLOOKUP("",A1:A5,,0)', [[""], ["=NA()"]]), [["#N/A"]]);
  });

  it("spills one answer per lookup value", () => {
    const sheet = [
      ["acme", "Acme Corp"],
      ["globex", "Globex Inc"],
    ];
    assert.deepEqual(spilledBeside("=FUZZYLOOKUP(A1:A2,B1:B2,,0.4)", sheet), [["Acme Corp"], ["Globex Inc"]]);
  });

  it("refuses a threshold outside 0 to 1, an unknown method, a table, and a return array of another length", () => {
    assert.deepEqual(spilledBeside('=FUZZYLOOKUP("a",A1:A5,,1.5)', rows), [["#NUM!"]]);
    assert.deepEqual(spilledBeside('=FUZZYLOOKUP("a",A1:A5,,-0.1)', rows), [["#NUM!"]]);
    assert.deepEqual(spilledBeside('=FUZZYLOOKUP("a",A1:A5,,,"jaro")', rows), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside('=FUZZYLOOKUP("a",A1:B5)', rows), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside('=FUZZYLOOKUP("a",A1:A5,B1:B4)', rows), [["#VALUE!"]]);
  });
});

const baseSeed = Number(process.env["FUZZY_TEXT_SEED"] ?? Date.now() % 1_000_000);
const CASES = 400;
const LONGEST = 10;
const ALPHABET = ["a", "b", "c", "A", "東", "京", "𠮷", " "];

const randomText = (random: () => number): string => Array.from({ length: Math.floor(random() * LONGEST) }, () => pick(random, ALPHABET)).join("");

describe(`the measures over generated texts (seed ${baseSeed})`, () => {
  it("are symmetric, within 0 to 1, and 1 only for the same text", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const [a, b] = [codePoints(randomText(random)), codePoints(randomText(random))];
      FUZZY_METHODS.forEach((method) => {
        const score = method === "levenshtein" ? levenshteinSimilarity(a, b) : jaroWinklerSimilarity(a, b);
        const swapped = method === "levenshtein" ? levenshteinSimilarity(b, a) : jaroWinklerSimilarity(b, a);
        assert.ok(score >= 0 && score <= 1 && Math.abs(score - swapped) <= TOLERANCE, `seed ${baseSeed} ${method}`);
        assert.equal(score === 1, a.join() === b.join(), `seed ${baseSeed} ${method}`);
      });
    });
  });

  it("the Levenshtein distance obeys the triangle inequality and is at least the length difference", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const [a, b, c] = [randomText(random), randomText(random), randomText(random)].map(codePoints);
      const [ab, bc, ac] = [levenshteinDistance(a, b), levenshteinDistance(b, c), levenshteinDistance(a, c)];
      assert.ok(ac <= ab + bc, `seed ${baseSeed}`);
      assert.ok(ab >= Math.abs(a.length - b.length) && ab <= Math.max(a.length, b.length), `seed ${baseSeed}`);
    });
  });

  it("bestMatch with the length filter answers what scoring every candidate answers", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: CASES }).forEach(() => {
      const query = codePoints(randomText(random));
      const candidates = Array.from({ length: 1 + Math.floor(random() * 6) }, () => codePoints(randomText(random)));
      const threshold = Math.floor(random() * 11) / 10;
      const scores = candidates.map((candidate) => levenshteinSimilarity(query, candidate));
      const best = Math.max(...scores);
      const expected = best >= threshold ? { index: scores.indexOf(best), score: best } : null;
      assert.deepEqual(bestMatch({ query, candidates, threshold, method: "levenshtein" }), expected, `seed ${baseSeed}`);
    });
  });
});
