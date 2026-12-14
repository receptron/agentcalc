// A union of references (`(A1:A2,C1)`) read as a value: by the functions that read every argument as
// a list of values, by INDEX's area_num, and AREAS of an INDEX (#363).
// The generated check: a union-reading function over a union answers what it answers given the
// areas as separate arguments, and INDEX's area_num picks that area. Rerun with UNION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import { indexToColumn } from "../../src/engine/parser.ts";
import { areaCount, unionPieces } from "../../src/engine/referenceAreas.ts";
import { readsUnionAreas, spreadUnionArguments } from "../../src/engine/unionArguments.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { isToolPakFunction } from "../../src/engine/emptyArgumentRefusal.ts";

// From this many arguments up, a function is read as taking a list of values (registered ones use 253 to 255, or no limit).
const MANY_ARGUMENTS = 30;
// Excel nests up to 64 functions; the second is past where this engine stops reading (#ERROR! either way).
const DEEP_NESTING = 64;
const DEEPER_THAN_THE_ENGINE_READS = 1000;

const ROWS = [
  [1, 10],
  [2, 20],
  [3, 30],
];

describe("a union given to a function that reads lists of values", () => {
  it("reads each area, as Excel does", () => {
    assert.equal(valueBelow(ROWS, "=SUM((A1:A2,B1))"), 13);
    assert.equal(valueBelow(ROWS, "=SUM((A1:A2,B1),100)"), 113);
    assert.equal(valueBelow(ROWS, "=COUNT((A1:A2,B1))"), 3);
    assert.equal(valueBelow(ROWS, "=COUNTA((A1:A2,B1))"), 3);
    assert.equal(valueBelow(ROWS, "=AVERAGE((A1:A3,B1:B3))"), 11);
    assert.equal(valueBelow(ROWS, "=MAX((A1,B3))"), 30);
    assert.equal(valueBelow(ROWS, "=SUM(((A1,A2),B1))"), 13);
    assert.equal(valueBelow(ROWS, "=ROUND(SUM((A1,B1))/3,1)"), 3.7);
    assert.equal(valueBelow(ROWS, "=LET(x,(A1,B1),SUM(x))"), 11);
    assert.equal(valueBelow(ROWS, "=LET(x,(A1,B1),AREAS(x))"), 2);
  });

  it("leaves a bracketed value, a lone reference and text alone", () => {
    assert.equal(spreadUnionArguments("SUM((A1+B1),2)"), "SUM((A1+B1),2)");
    assert.equal(spreadUnionArguments("SUM((A1),B1)"), "SUM((A1),B1)");
    assert.equal(spreadUnionArguments("SUM((A1,B1)+0)"), "SUM((A1,B1)+0)");
    assert.equal(spreadUnionArguments("SUM(1,(A1,B1) * 2)"), "SUM(1,(A1,B1) * 2)");
    assert.equal(spreadUnionArguments("SUM( (A1,B1) ,2)"), "SUM( A1,B1 ,2)");
    assert.equal(spreadUnionArguments("SUM((1,2))"), "SUM((1,2))");
    assert.equal(spreadUnionArguments('SUM(LEN("(A1,B1)"))'), 'SUM(LEN("(A1,B1)"))');
    assert.equal(spreadUnionArguments("INDEX((A1,B1),1)"), "INDEX((A1,B1),1)");
    assert.equal(spreadUnionArguments("SUM(1,MAX((A1,B1)))"), "SUM(1,MAX(A1,B1))");
    assert.equal(spreadUnionArguments("LET(MAX,LAMBDA(x,x+100),MAX((A1,B1)))"), "LET(MAX,LAMBDA(x,x+100),MAX((A1,B1)))");
  });

  it("leaves a name a LET binds to a LAMBDA calling that LAMBDA", () => {
    assert.equal(valueBelow(ROWS, "=LET(MAX,LAMBDA(x,x+100),MAX((A1,B1)))"), valueBelow(ROWS, "=LET(F,LAMBDA(x,x+100),F((A1,B1)))"));
    assert.equal(valueBelow(ROWS, "=LET(k,2,SUM((A1,B1))*k)"), 22);
  });
});

// Functions that take any number of arguments but do not read a union area by area: LAMBDA's are
// parameters; CONCATENATE reads no ranges; CARTESIAN reads each argument as one list; HSTACK, VSTACK, SUMPRODUCT, SORTBY, CHOOSECOLS, CHOOSEROWS and
// ANOVA.TEST (and ANOVA.TABLE, KRUSKAL.TEST, LEVENE.TEST, FLIGNER.TEST, BARTLETT.TEST, TUKEY.HSD, FRIEDMAN.TEST, DUNN.TEST, DUNNETT.TEST and CONOVER.TEST, one group per argument) read each argument as one array (Excel answers #VALUE! for SUMPRODUCT over a union); an
// Analysis ToolPak function (GCD, LCM, MULTINOMIAL, IMSUM, IMPRODUCT) reads none (decided by the rule); the *IFS functions pair ranges with criteria; LET, MAP, IFS, CHOOSE and SWITCH
// evaluate their pieces themselves; AGGREGATE's array form takes a k after the array, which splicing areas
// in would move; CONCAT and TEXTJOIN answer #VALUE! in Excel; JOIN, SORTN, FLATTEN, COUNTUNIQUE,
// COUNTUNIQUEIFS and AVERAGE.WEIGHTED come from Google Sheets, which has no union; GETPIVOTDATA takes
// field and item pairs, not value lists.
const NOT_UNION_READERS = new Set([
  "LAMBDA",
  "CONCATENATE",
  "CONCAT",
  "TEXTJOIN",
  "JOIN",
  "SORTN",
  "AVERAGE.WEIGHTED",
  "FLATTEN",
  "COUNTUNIQUE",
  "COUNTUNIQUEIFS",
  "HSTACK",
  "VSTACK",
  "APPEND",
  "CARTESIAN",
  "SUMPRODUCT",
  "SORTBY",
  "CHOOSECOLS",
  "CHOOSEROWS",
  "ANOVA.TEST",
  "ANOVA.TABLE",
  "KRUSKAL.TEST",
  "LEVENE.TEST",
  "FLIGNER.TEST",
  "BARTLETT.TEST",
  "TUKEY.HSD",
  "FRIEDMAN.TEST",
  "DUNN.TEST",
  "DUNNETT.TEST",
  "CONOVER.TEST",
  "SUMIFS",
  "COUNTIFS",
  "MAXIFS",
  "MINIFS",
  "AVERAGEIFS",
  "LET",
  "MAP",
  "IFS",
  "CHOOSE",
  "SWITCH",
  "AGGREGATE",
  "GETPIVOTDATA",
]);
// Past any function's leading arguments: a function reading value lists from there reads a union there.
const PAST_LEADING_ARGUMENTS = 254;

describe("the union readers", () => {
  it("decide every function that takes any number of arguments", () => {
    const undecided = functionRegistry
      .getAllFunctions()
      .filter((definition) => definition.internal !== true && (definition.maxArgs ?? Infinity) >= MANY_ARGUMENTS)
      .map((definition) => definition.name)
      .filter((name) => !readsUnionAreas(name, PAST_LEADING_ARGUMENTS) && !NOT_UNION_READERS.has(name) && !isToolPakFunction(name));
    assert.deepEqual(undecided, []);
  });

  it("read a union in the statistics, math and logic they were added for", () => {
    assert.equal(valueBelow(ROWS, "=MODE.MULT((A1:A3,A1))"), 1);
    assert.equal(valueBelow(ROWS, "=AND((A1,B1))"), true);
  });

  it("read a union in the value lists after a function's leading arguments", () => {
    assert.equal(valueBelow(ROWS, "=NPV(0,(A1,B1))"), 11);
    assert.equal(valueBelow(ROWS, "=SUBTOTAL(9,(A1,B1))"), 11);
    assert.equal(valueBelow(ROWS, "=SUBTOTAL(2,(A1,B1),A3)"), 3);
    assert.equal(spreadUnionArguments("NPV((A1,B1),A2)"), "NPV((A1,B1),A2)");
    assert.equal(spreadUnionArguments("SUBTOTAL(9,{1,2},(A1,B1))"), "SUBTOTAL(9,{1,2},A1,B1)");
    assert.equal(valueBelow(ROWS, "=ROUND(SKEW.P((A1:A3,B1:B3)),6)"), valueBelow(ROWS, "=ROUND(SKEW.P(A1:A3,B1:B3),6)"));
  });
});

const nested = (depth: number, inner: string): string => `=${"SUM(".repeat(depth)}${inner}${")".repeat(depth)}`;

describe("deep nesting", () => {
  it("answers as the same formula written without a union, and the rewrite is one pass", () => {
    [DEEP_NESTING, DEEPER_THAN_THE_ENGINE_READS].forEach((depth) => {
      assert.equal(valueBelow(ROWS, nested(depth, "(A1,B1)")), valueBelow(ROWS, nested(depth, "A1,B1")), `depth ${depth}`);
    });
    const deepest = nested(DEEPER_THAN_THE_ENGINE_READS, "(A1,B1)").slice(1);
    assert.equal(spreadUnionArguments(deepest), nested(DEEPER_THAN_THE_ENGINE_READS, "A1,B1").slice(1));
  });
});

describe("INDEX's area_num", () => {
  it("picks that area of a union, the first when left out", () => {
    assert.equal(valueBelow(ROWS, "=INDEX((A1:A3,B1:B3),1,1,2)"), 10);
    assert.equal(valueBelow(ROWS, "=INDEX((A1:A3,B1:B3),3,1,2)"), 30);
    assert.equal(valueBelow(ROWS, "=INDEX((A1:A3,B1:B3),2,1)"), 2);
    assert.equal(valueBelow(ROWS, "=INDEX((A1:A2,B1),1,1,2)"), 10);
    assert.equal(valueBelow(ROWS, "=INDEX((A1,B1),1,1,1)"), 1);
    assert.equal(valueBelow(ROWS, "=AREAS(INDEX((A1:A2,B1),1,1,2))"), 1);
  });

  it("names a cell beside the range operator, area_num included", () => {
    assert.equal(valueBelow(ROWS, "=SUM(A1:INDEX(A1:B3,2,2,1))"), 33);
    assert.equal(valueBelow(ROWS, "=SUM(A1:INDEX((A1:A3,B1:B3),2,1,2))"), 33);
    assert.equal(valueBelow(ROWS, "=SUM(A1:INDEX((A1:A3,B1:B3),2,1,3))"), "#REF!");
    assert.equal(valueBelow(ROWS, "=SUM(A1:INDEX(A1:B3,2,2))"), 33);
  });

  it("reads a single cell as a table of one, as INDEX and VLOOKUP do in Excel", () => {
    assert.equal(valueBelow(ROWS, "=INDEX(B2,1,1)"), 20);
    assert.equal(valueBelow(ROWS, "=INDEX(S!B2,1)"), 20);
    assert.equal(valueBelow(ROWS, "=INDEX(B2,2,1)"), "#REF!");
    assert.equal(valueBelow(ROWS, "=VLOOKUP(2,A2,1,FALSE)"), 2);
  });

  it("is #REF! past the last area and #VALUE! below 1", () => {
    assert.equal(valueBelow(ROWS, "=INDEX((A1:A3,B1:B3),1,1,3)"), "#REF!");
    assert.equal(valueBelow(ROWS, "=INDEX(A1:B3,1,1,2)"), "#REF!");
    assert.equal(valueBelow(ROWS, "=INDEX(A1:B3,1,1,0)"), "#VALUE!");
    assert.equal(valueBelow(ROWS, "=INDEX(A1:B3,2,2,1)"), 20);
    assert.equal(valueBelow(ROWS, "=INDEX(A1:B3,2,2,)"), 20);
  });

  it("is #VALUE! for an array, which takes three arguments", () => {
    assert.equal(valueBelow(ROWS, "=INDEX({1,2},1,1,1)"), "#VALUE!");
    assert.equal(valueBelow(ROWS, "=INDEX(SEQUENCE(2),1,1,2)"), "#VALUE!");
    assert.equal(valueBelow(ROWS, "=INDEX({1,2},1,1,1/0)"), "#VALUE!");
    assert.equal(valueBelow(ROWS, "=INDEX((A1:A3,B1:B3),1,1,1/0)"), "#DIV/0!");
    assert.equal(valueBelow(ROWS, "=INDEX({1,2},1,2)"), 2);
  });
});

describe("AREAS of an INDEX", () => {
  it("is 1, as INDEX names one area", () => {
    assert.equal(valueBelow(ROWS, "=AREAS(INDEX((A1:A3,B1:B3),1,1,2))"), 1);
    assert.equal(valueBelow(ROWS, "=AREAS(INDEX(A1:B3,1,1))"), 1);
    assert.equal(valueBelow(ROWS, "=AREAS(INDEX(A1:B3,0,1))"), 1);
  });

  it("is INDEX's error, and #VALUE! for an INDEX of an array", () => {
    assert.equal(valueBelow(ROWS, "=AREAS(INDEX((A1:A3,B1:B3),1,1,3))"), "#REF!");
    assert.equal(valueBelow(ROWS, "=AREAS(INDEX({1,2},1,1))"), "#VALUE!");
  });
});

describe("unionPieces", () => {
  it("flattens a union into its references, and counts as AREAS does", () => {
    assert.deepEqual(unionPieces("((A1,B1:B2),C3)"), ["A1", "B1:B2", "C3"]);
    assert.deepEqual(unionPieces("A1:B2"), ["A1:B2"]);
    assert.equal(unionPieces("(A1,1)"), null);
    assert.equal(areaCount("(B2:D4,E5,F6:I9)"), 3);
  });
});

const baseSeed = Number(process.env["UNION_SEED"] ?? Date.now() % 1_000_000);
const SIZE = 5;
const READERS = ["SUM", "COUNT", "MAX", "MIN", "AVERAGE", "PRODUCT", "COUNTA"];

describe(`unions, generated (seed ${baseSeed})`, () => {
  it("a reader over a union answers as over the areas, and area_num picks the area", () => {
    const random = seededRandom(baseSeed);
    const grid = Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => Math.floor(random() * 20) - 5));
    const position = (): number => Math.floor(random() * SIZE);
    const area = (): string => {
      const [top, left] = [position(), position()];
      const [bottom, right] = [Math.min(SIZE - 1, top + Math.floor(random() * 2)), Math.min(SIZE - 1, left + Math.floor(random() * 2))];
      return `${indexToColumn(left)}${top + 1}:${indexToColumn(right)}${bottom + 1}`;
    };
    Array.from({ length: 40 }).forEach(() => {
      const areas = Array.from({ length: 2 + Math.floor(random() * 3) }, area);
      const reader = READERS[Math.floor(random() * READERS.length)] ?? "SUM";
      const label = `seed ${baseSeed}: ${reader}((${areas.join(",")}))`;
      assert.equal(valueBelow(grid, `=${reader}((${areas.join(",")}))`), valueBelow(grid, `=${reader}(${areas.join(",")})`), label);
      const picked = Math.floor(random() * areas.length);
      assert.equal(valueBelow(grid, `=INDEX((${areas.join(",")}),1,1,${picked + 1})`), valueBelow(grid, `=INDEX(${areas[picked]},1,1)`), label);
    });
  });
});
