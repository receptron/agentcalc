import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isPermittedValueLet } from "../../src/engine/permittedValueLet.ts";
import { MAX_BRACKET_DEPTH } from "../../src/engine/drawingFallback.ts";

const RULES = {
  isPermittedCall: (name: string): boolean => name !== "CHART",
  isBuiltIn: (name: string): boolean => ["RAND", "IF", "SUM", "LOG10"].includes(name),
};
const permitted = (words: string): boolean => isPermittedValueLet(words, RULES);

// A run of digits into a word long enough that trying each split of the digits would outlast SCAN_TIMEOUT_MS.
const LONG_DIGITS = 100000;
const SCAN_TIMEOUT_MS = 5000;

const PERMITTED: readonly string[] = [
  "LET(x,RAND(),x)",
  "LET(x,RAND(),y,x*2,y/0)",
  "LET(x,RAND(),LET(y,x,y/0))",
  "LET(x,RAND(),LOG10(x)/0)",
  "LET(x,RAND(),1E3*x/0)",
  "LET(x,RAND(),1.5E-3*.5+x)",
  "LET(x,RAND(),{1;2}*x)",
  "LET(x,ABS(LET(y,RAND(),y)),x)",
  "LET(x,RAND(),y,{1,2},x/0)",
  `LET(x,RAND(),${"(".repeat(MAX_BRACKET_DEPTH - 1)}x${")".repeat(MAX_BRACKET_DEPTH - 1)})`,
  "LET(x,RAND(),IF(x,x/0,    /((1))))",
  "LET(x,RAND(),x%)",
  " LET( x , RAND() , x ) ",
];

const REFUSED: readonly string[] = [
  "",
  "x",
  "SUM(LET(x,RAND(),x))",
  "LET(x,RAND(),x)+1",
  "LET(x,RAND(),x)(1)",
  "LET(x,RAND(),x))",
  "LET(x,RAND(),x",
  "LET(x,RAND(),x,x)",
  "LET(x,RAND())",
  "LET(x,RAND(),y)",
  "LET(x,RAND(),y,IF(x,x/0,z),z,1,y)",
  "LET(x,x,x)",
  "LET(x,RAND(),IF(x,x/0,LET(y,1,y)+y))",
  "LET(x,RAND(),1A1+x)",
  "LET(x,RAND(),.A2+x)",
  "LET(x,RAND(),2x)",
  "LET(A1,RAND(),A1)",
  "LET(R1C1,RAND(),R1C1)",
  "LET(rand,RAND(),rand)",
  "LET(x+1,RAND(),x)",
  "LET(x,RAND(),A1:A2)",
  "LET(x,RAND(),S!A1)",
  "LET(x,RAND(),$A$1)",
  "LET(x,RAND(),[x])",
  "LET(x,RAND(),(x,x))",
  "LET(x,RAND(),INDIRECT(x))",
  "LET(x,RAND(),OFFSET(x,0,0))",
  "LET(x,RAND(),INDEX(x,1))",
  "LET(x,RAND(),LAMBDA(v,v)(x))",
  "LET(x,RAND(),CHART(x))",
  "LET(x,RAND(),x)'",
  "LET(x,RAND(),y,{1,z,2},IF(x,x/0,z))",
  "LET(x,ABS(LET(y,RAND(),y)+0),x)",
  "LET(x,RAND(),LET(y,x,y)/0)",
  "LET(x,RAND(),LOG10 (1))",
  "LET (x,RAND(),x)",
  "LET(x,RAND(),{x})",
  "LET(x,RAND(),{1;{2}})",
  `LET(x,RAND(),${"(".repeat(MAX_BRACKET_DEPTH)}x${")".repeat(MAX_BRACKET_DEPTH)})`,
];

describe("isPermittedValueLet", () => {
  it("permits a whole LET whose every bare word is bound where it is written", () => {
    assert.deepEqual(
      PERMITTED.filter((shape) => !permitted(shape)),
      [],
    );
  });

  it("refuses every other text", () => {
    assert.deepEqual(REFUSED.filter(permitted), []);
  });

  it("refuses a long run of digits into a word in one pass", () => {
    const started_ms = performance.now();
    assert.equal(permitted(`LET(x,RAND(),${"1".repeat(LONG_DIGITS)}A)`), false);
    assert.ok(performance.now() - started_ms < SCAN_TIMEOUT_MS);
  });
});
