// The lookups' search order (#680 rows 12 and 17): Excel's binary searches over unsorted lists, its order
// across kinds for XLOOKUP and XMATCH, blank cells, and match mode 3. The generated checks compare the
// binary search with a scan over sorted lists. Rerun with LOOKUPSEARCH_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { FOREIGN, approximateSearch, descendingScan, sortedSearch } from "../../src/engine/functions/lookupSearch.ts";
import {
  approximateMatchIndex,
  binarySearchIndex,
  classicOrder,
  crossTypeOrder,
  firstMatchingText,
  isSameLookupCell,
  isSameLookupValue,
  type LookupCell,
} from "../../src/engine/functions/lookup-math.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";

const NA = spreadsheetError("#N/A");
const DIV0 = spreadsheetError("#DIV/0!");
const VALUE = spreadsheetError("#VALUE!");
const NUM = spreadsheetError("#NUM!");

const probeOf =
  (values: readonly number[], target: number) =>
  (index: number): number =>
    Number.isNaN(values[index]) ? FOREIGN : Math.sign((values[index] ?? 0) - target);

describe("approximateSearch", () => {
  it("finds the last value at or below the target in a sorted list", () => {
    assert.equal(approximateSearch(4, probeOf([1, 3, 5, 7], 5)), 2);
    assert.equal(approximateSearch(4, probeOf([1, 3, 5, 7], 6)), 2);
    assert.equal(approximateSearch(4, probeOf([1, 3, 3, 3], 3)), 3);
  });

  it("lands where Excel's bisection lands in an unsorted list", () => {
    // =MATCH(15,{30;10;20},1) is 2 in Excel: the middle probe 10 is below, then 20 is above.
    assert.equal(approximateSearch(3, probeOf([30, 10, 20], 15)), 1);
    assert.equal(approximateSearch(3, probeOf([30, 10, 20], 5)), -1);
  });

  it("looks past a foreign probe to the next comparable cell", () => {
    assert.equal(approximateSearch(3, probeOf([1, Number.NaN, 3], 5)), 2);
    assert.equal(approximateSearch(4, probeOf([1, Number.NaN, 5, 5], 5)), 3);
    assert.equal(approximateSearch(3, probeOf([1, Number.NaN, 9], 5)), 0);
    assert.equal(approximateSearch(3, probeOf([Number.NaN, Number.NaN, Number.NaN], 5)), -1);
  });

  it("is -1 for an empty list or nothing at or below", () => {
    assert.equal(approximateSearch(0, probeOf([], 5)), -1);
    assert.equal(approximateSearch(2, probeOf([7, 9], 5)), -1);
  });
});

describe("descendingScan", () => {
  it("answers the first equal cell, else the last above before the first below", () => {
    assert.equal(descendingScan(4, probeOf([7, 5, 5, 1], 5)), 1);
    assert.equal(descendingScan(4, probeOf([7, 6, 3, 9], 5)), 1);
    assert.equal(descendingScan(3, probeOf([7, Number.NaN, 6], 5)), 2);
  });

  it("is -1 when the first comparable cell is below, or none is comparable", () => {
    assert.equal(descendingScan(2, probeOf([3, 9], 5)), -1);
    assert.equal(descendingScan(1, probeOf([Number.NaN], 5)), -1);
    assert.equal(descendingScan(0, probeOf([], 5)), -1);
  });
});

describe("sortedSearch", () => {
  it("remembers an equal probe and goes on toward the start, or the end with preferLast", () => {
    assert.equal(sortedSearch(4, false, false, probeOf([1, 2, 2, 3], 2)).found, 1);
    assert.equal(sortedSearch(4, true, true, probeOf([3, 2, 2, 1], 2)).found, 2);
  });

  it("ends between the neighbours of a missing value", () => {
    const ended = sortedSearch(4, false, false, probeOf([1, 2, 4, 5], 3));
    assert.deepEqual([ended.found, ended.hi, ended.lo], [-1, 1, 2]);
    assert.deepEqual(sortedSearch(0, false, false, probeOf([], 3)), { found: -1, lo: 0, hi: -1 });
  });
});

describe("classicOrder", () => {
  it("compares values of one kind, texts without regard to case", () => {
    assert.equal(classicOrder(1, 2), -1);
    assert.equal(classicOrder("B", "a"), 1);
    assert.equal(classicOrder("A", "a"), 0);
    assert.equal(classicOrder(true, false), 1);
  });

  it("is foreign across kinds, for an error and for a blank cell", () => {
    [
      [1, "1"],
      ["a", 1],
      [true, 1],
      [NA, 1],
      [null, 0],
      [0, null],
    ].forEach(([cell = null, target = null]) => assert.equal(classicOrder(cell, target), FOREIGN));
  });
});

describe("approximateMatchIndex", () => {
  it("passes over blank cells, which are no 0", () => {
    assert.equal(approximateMatchIndex([null, 7, "x"], 0, 1), -1);
    assert.equal(approximateMatchIndex([null, 7, "x"], 0, -1), 1);
    assert.equal(approximateMatchIndex([null, 2, 3], 2, 1), 1);
  });

  it("follows Excel over error cells (recorded MATCH(80,…,1) answers)", () => {
    assert.equal(approximateMatchIndex([10, 20, 30, NA, 80, 50, 60, 70], 80, 1), 4);
    assert.equal(approximateMatchIndex([10, NA, 20, 30, 80, 50, 60, 70], 75, 1), 7);
  });
});

describe("crossTypeOrder", () => {
  it("orders numbers, texts, logicals, errors and blanks in that order", () => {
    const ascending: LookupCell[] = [-1, 99, "", "a", "Z", false, true, spreadsheetError("#NULL!"), DIV0, VALUE, NUM, NA, null];
    ascending.forEach((left, i) =>
      ascending.forEach((right, j) => assert.equal(crossTypeOrder(left, right), Math.sign(i - j), `${String(left)} ${String(right)}`)),
    );
  });

  it("finds equal texts that differ in case, and ranks this engine's #ERROR! after Excel's errors", () => {
    assert.equal(crossTypeOrder("abc", "ABC"), 0);
    assert.equal(crossTypeOrder(spreadsheetError("#ERROR!"), NA), 1);
    assert.equal(crossTypeOrder(spreadsheetError("#ERROR!"), spreadsheetError("#CALC!")), 0);
  });
});

describe("binarySearchIndex", () => {
  it("finds an exact value, else the neighbour on the asked side", () => {
    assert.equal(binarySearchIndex([1, 2, 4, 5], 4, 0, false), 2);
    assert.equal(binarySearchIndex([1, 2, 4, 5], 3, 0, false), -1);
    assert.equal(binarySearchIndex([1, 2, 4, 5], 3, -1, false), 1);
    assert.equal(binarySearchIndex([1, 2, 4, 5], 3, 1, false), 2);
    assert.equal(binarySearchIndex([5, 4, 2, 1], 3, -1, true), 2);
    assert.equal(binarySearchIndex([5, 4, 2, 1], 3, 1, true), 1);
  });

  it("is -1 past either end, and for an empty list", () => {
    assert.equal(binarySearchIndex([1, 2], 0, -1, false), -1);
    assert.equal(binarySearchIndex([1, 2], 9, 1, false), -1);
    assert.equal(binarySearchIndex([], 1, 1, false), -1);
  });

  it("orders across kinds: a text sorts after every number", () => {
    assert.equal(binarySearchIndex([1, 2, "a", "b"], 5, 1, false), 2);
    assert.equal(binarySearchIndex([1, 2, "a", true], "c", -1, false), 3 - 1);
  });
});

describe("isSameLookupCell and isSameLookupValue", () => {
  it("match a blank cell only with a blank lookup value", () => {
    assert.equal(isSameLookupCell(null, null, "collation"), true);
    assert.equal(isSameLookupCell(null, 0, "characters"), false);
    assert.equal(isSameLookupCell(null, "", "characters"), false);
    assert.equal(isSameLookupCell(0, null, "collation"), false);
    assert.equal(isSameLookupCell("", null, "collation"), false);
  });

  it("match a logical only with the same logical", () => {
    assert.equal(isSameLookupValue(true, true, "collation"), true);
    assert.equal(isSameLookupValue(true, 1, "collation"), false);
    assert.equal(isSameLookupValue(0, false, "characters"), false);
    assert.equal(isSameLookupValue("1", true, "characters"), false);
  });

  it("match texts as the rule compares them, and a number only with the same number", () => {
    assert.equal(isSameLookupValue("abc", "ABC", "characters"), true);
    assert.equal(isSameLookupValue(10, 10, "characters"), true);
    assert.equal(isSameLookupValue(10, 11, "characters"), false);
  });

  it("never match a number with a text, even one that reads as it", () => {
    ["10", " 10 ", "1e1", "10.0"].forEach((text) => {
      assert.equal(isSameLookupValue(text, 10, "characters"), false, text);
      assert.equal(isSameLookupValue(10, text, "collation"), false, text);
    });
    assert.equal(isSameLookupValue("", 0, "characters"), false);
    assert.equal(isSameLookupValue(0, "0", "collation"), false);
  });
});

describe("firstMatchingText", () => {
  it("finds the first (or last) text that matches, passing over a blank cell or an error", () => {
    const texts = [null, "abc", "xbx", "abd"];
    assert.equal(
      firstMatchingText(texts, (text) => text.includes("b"), 1),
      1,
    );
    assert.equal(
      firstMatchingText(texts, (text) => text.includes("b"), -1),
      3,
    );
    assert.equal(
      firstMatchingText(texts, (text) => text === "", 1),
      -1,
    );
    assert.equal(
      firstMatchingText([], () => true, 1),
      -1,
    );
  });
});

const column = (cells: StoredCellValue[]): StoredCellValue[][] => cells.map((cell) => [cell]);

describe("through the lookups", () => {
  it("answers a lookup value's error before anything else", () => {
    assert.equal(valueBelow(column([10, 20]), "=MATCH(#REF!,A1:A2,0)"), "#REF!");
    assert.equal(valueBelow([[10, 1]], "=VLOOKUP(1/0,A1:B1,3,FALSE)"), "#DIV/0!");
    assert.equal(valueBelow(column([10]), "=XMATCH(NA(),A1:A1)"), "#N/A");
  });

  it("reads XLOOKUP's if_not_found only on a miss; written empty it is #N/A", () => {
    assert.equal(valueBelow([[10, "ten"]], "=XLOOKUP(10,A1:A1,B1:B1,1/0)"), "ten");
    assert.equal(valueBelow([[10, "ten"]], "=XLOOKUP(11,A1:A1,B1:B1,1/0)"), "#DIV/0!");
    assert.equal(valueBelow([[10, "ten"]], "=XLOOKUP(11,A1:A1,B1:B1,,1)"), "#N/A");
  });

  it("matches a blank cell with no 0 in MATCH and VLOOKUP, and a blank lookup value with no 0 in XLOOKUP", () => {
    const table = [
      ["", 20],
      [7, 10],
    ];
    assert.equal(valueBelow(table, "=VLOOKUP(0,A1:B2,2,FALSE)"), "#N/A");
    assert.equal(valueBelow(table, "=MATCH(D1,A1:A2,0)"), "#N/A");
    assert.equal(valueBelow(table, "=XLOOKUP(D1,A1:A2,B1:B2)"), 20);
    assert.equal(valueBelow([[0, 20]], "=XLOOKUP(D1,A1:A1,B1:B1)"), "#N/A");
    assert.equal(valueBelow([[0, 20]], "=VLOOKUP(D1,A1:B1,2,FALSE)"), 20);
  });

  it("bisects an unsorted list as Excel does", () => {
    assert.equal(valueBelow(column([30, 10, 20]), "=MATCH(15,A1:A3,1)"), 2);
    assert.equal(valueBelow(column([3, 1, 2]), "=XMATCH(3,A1:A3,0,2)"), "#N/A");
  });

  it("finds the next larger across kinds in XLOOKUP, a text after every number", () => {
    assert.equal(valueBelow(column([2, 5, true, "ala"]), "=XMATCH(10,A1:A4,1)"), 4);
    assert.equal(valueBelow(column([2, 5, true, "ala"]), "=XMATCH(1,A1:A4,1)"), 1);
  });

  it("takes match mode 3 as a case-sensitive regular expression, refusing it with a binary search", () => {
    assert.equal(valueBelow(column(["xabcx", "abc"]), '=XMATCH("^a.c$",A1:A2,3)'), 2);
    assert.equal(valueBelow(column(["ABC", "abc"]), '=XMATCH("abc",A1:A2,3)'), 2);
    assert.equal(valueBelow(column([123, "x"]), '=XMATCH("12",A1:A2,3)'), 1);
    assert.equal(valueBelow(column(["a", "b"]), '=XMATCH("",A1:A2,3,-1)'), 2);
    assert.equal(valueBelow(column(["a", "b"]), '=XMATCH("(",A1:A2,3)'), "#VALUE!");
    assert.equal(valueBelow(column(["a", "b"]), '=XMATCH("a",A1:A2,3,2)'), "#VALUE!");
    assert.equal(valueBelow(column(["a", "b"]), '=XLOOKUP("z",A1:A2,A1:A2,"none",3)'), "none");
  });
});

const baseSeed = Number(process.env["LOOKUPSEARCH_SEED"] ?? Date.now() % 1_000_000);

describe(`generated (seed ${baseSeed})`, () => {
  it("over a sorted list, the binary searches answer what a scan answers", () => {
    const random = seededRandom(baseSeed);
    const numberOf = (): number => Math.floor(random() * 10);
    Array.from({ length: 2000 }).forEach(() => {
      const values = Array.from({ length: Math.floor(random() * 9) }, numberOf).toSorted((left, right) => left - right);
      const target = numberOf();
      const message = `seed ${baseSeed}: ${JSON.stringify(values)} ${target}`;
      const atOrBelow = values.findLastIndex((value) => value <= target);
      assert.equal(approximateMatchIndex(values, target, 1), atOrBelow, message);
      const exact = binarySearchIndex(values, target, 0, false);
      assert.equal(exact, values.indexOf(target), message);
      const larger = values.findIndex((value) => value >= target);
      const nextLarger = binarySearchIndex(values, target, 1, false);
      assert.equal(values[nextLarger], values[larger], message);
    });
  });
});
