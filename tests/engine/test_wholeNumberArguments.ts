// A whole-number argument is read as Excel reads it: most are snapped to a whole number they lie
// within 2^-22 of, then truncated (INDEX's row and column, SEQUENCE's and RANDARRAY's size, DATE's
// and TIME's parts, WEEKDAY's and WEEKNUM's return type, a database field number, ADDRESS's row
// and column, TEXTBEFORE's and TEXTAFTER's instance (taken down, so -1.5 is -2), FIXED's and DOLLAR's decimals, LEFT's,
// RIGHT's, LEFTB's and RIGHTB's count, FACT's n, VLOOKUP's and HLOOKUP's index); MID only
// truncates; the .INTL
// weekend number is only truncated; SMALL's and LARGE's k follow kthAscendingPlace. Expected
// answers are Excel's, as formulon recorded them. The generated check compares a call written with
// a near-whole or fractional argument with the call written with the whole number it is read as;
// rerun one seed with WHOLE_ARGS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { snappedWhole } from "../../src/engine/digitCount.ts";
import { kthAscendingPlace } from "../../src/engine/functions/analysis-math.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { expectAll, formulaValue, valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("snappedWhole", () => {
  it("snaps a value within 2^-22 of a whole number to it, then truncates toward zero", () => {
    assert.equal(snappedWhole(1.9999999), 2);
    assert.equal(snappedWhole(2.0000001), 2);
    assert.equal(snappedWhole(-0.9999999), -1);
    assert.equal(snappedWhole(1.99999977), 2);
  });

  it("truncates a value farther away, and keeps a whole number", () => {
    assert.equal(snappedWhole(1.9999997), 1);
    assert.equal(snappedWhole(1.9), 1);
    assert.equal(snappedWhole(-1.5), -1);
    assert.equal(snappedWhole(3), 3);
    assert.equal(snappedWhole(0), 0);
    assert.ok(Number.isNaN(snappedWhole(Number.NaN)));
  });
});

describe("kthAscendingPlace", () => {
  it("places LARGE's k from the top, snapped, and SMALL's truncated", () => {
    assert.equal(kthAscendingPlace(1, 3, true), 3);
    assert.equal(kthAscendingPlace(1.5, 3, true), 2);
    assert.equal(kthAscendingPlace(1.9999999, 3, true), 2);
    assert.equal(kthAscendingPlace(2.999, 3, false), 2);
    assert.equal(kthAscendingPlace(1.9999999, 3, false), 1);
  });

  it("is #NUM! for a k below 1 (before any snap), above the count, or no values", () => {
    assert.equal(kthAscendingPlace(0.9999999, 3, true), NUM_ERROR);
    assert.equal(kthAscendingPlace(0.5, 3, false), NUM_ERROR);
    assert.equal(kthAscendingPlace(3.0001, 3, false), NUM_ERROR);
    assert.equal(kthAscendingPlace(4, 3, true), NUM_ERROR);
    assert.equal(kthAscendingPlace(1, 0, true), NUM_ERROR);
  });
});

describe("a whole-number argument", () => {
  it("answers as Excel does", () => {
    expectAll([
      ["=INDEX({1;2;3},1.9999999)", 2],
      ["=INDEX({1,2,3},1,1.99999977)", 2],
      ["=COLUMNS(SEQUENCE(1,2.9999999))", 3],
      ["=ROWS(RANDARRAY(2.9999999))", 3],
      ["=WEEKDAY(1,1.9999999)", 7],
      ["=TIME(0,59.9999999,0)*24", 1],
      ["=TIME(1,-0.9999999,0)*1440", 59],
      ["=TIME(0,0,0.99999995)*86400", 1],
      ["=NETWORKDAYS.INTL(DATE(2025,1,1),DATE(2025,1,31),1.9999999)", 23],
      ["=SMALL({10;20;30},2.999)", 20],
      ["=SMALL({10;20;30},1.9)", 10],
      ["=LARGE({10;20;30},0.5)", "#NUM!"],
      ["=LARGE({1,2,3},0.9999999)", "#NUM!"],
      ["=LARGE({5,4,3,2,1},4.9999999)", 1],
    ]);
  });

  it("picks a reference's cell by a snapped row, where INDEX ends a range", () => {
    const rows = [[10], [20], [30]];
    assert.equal(valueBelow(rows, "=SUM(A1:INDEX(A1:A3,1.9999999))"), 30);
    assert.equal(valueBelow(rows, "=ROWS(A1:INDEX(A1:A3,2.9999999))"), 3);
    assert.equal(valueBelow(rows, "=ROWS(A1:INDEX(A1:A3,2.5))"), 2);
  });

  it("names a database field", () => {
    const rows = [
      ["a", "b", "c", "", "a"],
      [1, 2, 3, "", 1],
    ];
    assert.equal(valueBelow(rows, "=DSUM(A1:C2,2.9999999,E1:E2)"), 3);
    assert.equal(valueBelow(rows, "=DSUM(A1:C2,2.5,E1:E2)"), 2);
  });
});

// 2^-22 is 2.384185791e-7: 1.99999977 lies inside it, 1.9999997 outside.
describe("the snapped arguments of ADDRESS, TEXTBEFORE/TEXTAFTER, FIXED/DOLLAR, LEFT/RIGHT, FACT and VLOOKUP/HLOOKUP", () => {
  it("answer as Excel recorded them", () => {
    expectAll([
      ["=ADDRESS(1.9999999,1)", "$A$2"],
      ["=ADDRESS(1,1.9999999)", "$B$1"],
      ['=TEXTBEFORE("a-b-c","-",1.9999999)', "a-b"],
      ["=FIXED(1.23456,1.9999999)", "1.23"],
      ["=DOLLAR(1.23456,1.9999999)", "¥1.23"],
      ['=LEN(LEFT("abcdef",2.9999999))', 3],
      ['=LEN(RIGHT("abcdef",2.9999999))', 3],
      ['=LENB(LEFTB("abcdef",2.9999999))', 3],
      ['=LENB(RIGHTB("abcdef",2.9999999))', 3],
      ['=LEFT("abc",-0.0000001)', "#VALUE!"],
      ["=FACT(3.9999999)", 24],
      ["=FACT(10.9999997616)", 39916800],
      ["=FACT(10.999999761)", 3628800],
      ["=FACT(5.9)", 120],
      ["=VLOOKUP(1,{1,2,3},1.9999999,FALSE)", 2],
      ["=VLOOKUP(1,{1,2},0.9999999,FALSE)", 1],
      ["=VLOOKUP(1,{1,2},0.999999,FALSE)", "#VALUE!"],
      ["=VLOOKUP(1,{1,2},2.5,FALSE)", 2],
      ["=HLOOKUP(1,{1;2;3},1.9999999,FALSE)", 2],
      ["=HLOOKUP(1,{1;2},1.9,FALSE)", 1],
      ["=HLOOKUP(1,{1;2},0.5,FALSE)", "#VALUE!"],
    ]);
    assert.equal(valueBelow([[1, 5, 7]], "=VLOOKUP(1,A1:C1,2.9999999,FALSE)"), 7);
  });

  it("only truncate a value just outside 2^-22", () => {
    expectAll([
      ["=ADDRESS(1.9999997,1.9999997)", "$A$1"],
      ['=TEXTBEFORE("a-b-c","-",1.9999997)', "a"],
      ['=TEXTAFTER("a-b-c","-",1.9999997)', "b-c"],
      ["=FIXED(1.23456,1.9999997)", "1.2"],
      ["=DOLLAR(1.23456,1.9999997)", "¥1.2"],
      ['=LEFT("abcdef",2.9999997)', "ab"],
      ['=RIGHTB("abcdef",2.9999997)', "ef"],
      ["=FACT(10.999999761)", 3628800],
      ["=VLOOKUP(1,{1,2,3},1.9999997,FALSE)", 1],
      ["=HLOOKUP(1,{1;2},0.9999997,FALSE)", "#VALUE!"],
    ]);
  });
});

describe("the snapped arguments of ADDRESS, TEXTBEFORE/TEXTAFTER, FIXED/DOLLAR, LEFT/RIGHT, FACT and VLOOKUP/HLOOKUP", () => {
  it("snap on both sides of a whole number, negatives included", () => {
    expectAll([
      ["=ADDRESS(2.0000001,3.0000001)", "$C$2"],
      ['=TEXTBEFORE("a-b-c","-",-1.9999999)', "a"],
      ['=TEXTAFTER("a-b-c","-",-0.9999999)', "c"],
      ['=TEXTAFTER("a-b-c","-",1.9999999)', "c"],
      ["=FIXED(1234.567,-1.9999999)", "1,200"],
      ["=FIXED(1234.567,-0.9999999)", "1,230"],
      ["=DOLLAR(-1234.567,-1.9999999)", "¥-1,200"],
      ['=LEFT("abcdef",3.0000001)', "abc"],
      ["=FACT(4.0000001)", 24],
      ["=FACT(-0.9999999)", "#NUM!"],
      ["=FACT(-1)", "#NUM!"],
    ]);
  });

  it("keep their boundaries: zero, below the first position, past the last", () => {
    expectAll([
      ["=ADDRESS(0.9999999,1)", "#VALUE!"],
      ["=ADDRESS(1,0)", "#VALUE!"],
      ["=ADDRESS(1048575.9999999,16383.9999999)", "$XFD$1048576"],
      ["=ADDRESS(1048576.9999999,1)", "#VALUE!"],
      ['=TEXTBEFORE("a-b-c","-",0.0000001)', "#VALUE!"],
      ['=TEXTBEFORE("a-b-c","-",2.9999999)', "#N/A"],
      ["=FIXED(1.5,0.0000001)", "2"],
      ["=FIXED(1.5,127.0000001)", "1.5" + "0".repeat(126)],
      ["=FIXED(1.5,127.9999999)", "#VALUE!"],
      ['=LEFT("abc",0.0000001)', ""],
      ['=LEFT("abc",-0.5)', "#VALUE!"],
      ["=FACT(0.0000001)", 1],
      ["=FACT(170.0000001)", 7.257415615307994e306],
      ["=FACT(170.9999999)", "#NUM!"],
      ["=VLOOKUP(1,{1,2},0.0000001,FALSE)", "#VALUE!"],
      ["=VLOOKUP(1,{1,2},2.9999999,FALSE)", "#REF!"],
      ["=VLOOKUP(1,{1,2},-0.9999999,FALSE)", "#VALUE!"],
    ]);
  });
});

describe("the snapped arguments of ADDRESS, TEXTBEFORE/TEXTAFTER, FIXED/DOLLAR, LEFT/RIGHT, FACT and VLOOKUP/HLOOKUP", () => {
  it("read a number written as text and a logical value as the number they stand for", () => {
    expectAll([
      ['=ADDRESS("1.9999999",TRUE)', "$A$2"],
      ['=TEXTBEFORE("a-b-c","-","1.9999999")', "a-b"],
      ["=FIXED(1.23456,TRUE)", "1.2"],
      ['=LEFT("abcdef","2.9999999")', "abc"],
      ['=RIGHT("abcdef",TRUE)', "f"],
      ['=FACT("3.9999999")', 24],
      ["=FACT(TRUE)", 1],
      ['=VLOOKUP(1,{1,2},"1.9999999",FALSE)', 2],
      ["=HLOOKUP(1,{1;2},TRUE,FALSE)", 1],
      ['=LEFT("abc","x")', "#VALUE!"],
      ['=FACT("x")', "#VALUE!"],
    ]);
  });

  it("leave MID's start and count truncated, as Excel recorded", () => {
    expectAll([
      ['=MID("abcdef",1.9999999,1)', "a"],
      ['=LEN(MID("abcdef",1,2.9999999))', 2],
    ]);
  });
});

const baseSeed = Number(process.env["WHOLE_ARGS_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CASES = 200;
const SNAP_NOISE = 1e-7;
const FAR_NOISE = 3e-7;
const OFFSETS = [0, SNAP_NOISE, -SNAP_NOISE, FAR_NOISE, -FAR_NOISE, 0.5, -0.5];
// Calls taking one whole-number argument, written as text around it.
const CALLS: ((n: string) => string)[] = [
  (n) => `=INDEX({1;2;3;4},${n})`,
  (n) => `=COLUMNS(SEQUENCE(1,${n}))`,
  (n) => `=TIME(1,${n},0)`,
  (n) => `=N(DATE(2024,${n},1))`,
  (n) => `=WEEKDAY(45000,${n})`,
  (n) => `=ADDRESS(1+${n},1+${n})`,
  (n) => `=TEXTBEFORE("a-b-c-d","-",${n})`,
  (n) => `=TEXTAFTER("a-b-c-d","-",${n})`,
  (n) => `=FIXED(1234.5678,${n})`,
  (n) => `=DOLLAR(-1234.5678,-${n})`,
  (n) => `=LEFT("abcdef",${n})`,
  (n) => `=RIGHTB("abcdef",${n})`,
  (n) => `=FACT(${n})`,
  (n) => `=VLOOKUP(2,{1,10,100;2,20,200},${n},FALSE)`,
  (n) => `=HLOOKUP(2,{1,2;10,20;100,200},${n},FALSE)`,
];

describe(`a near-whole argument (seed ${baseSeed})`, () => {
  it("answers as the whole number it is read as", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const call = pick(random, CALLS);
      const value = 1 + Math.floor(random() * 3) + pick(random, OFFSETS);
      const written = call(String(value));
      assert.deepEqual(formulaValue(written), formulaValue(call(String(snappedWhole(value)))), `seed ${baseSeed}: ${written}`);
    });
  });
});
