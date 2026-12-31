// Which deciders draw one value alone, so a choice they decide may be left unheld after another draw (heldDecisions.ts).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { drawsScalarOnly } from "../../src/engine/scalarDraw.ts";

describe("drawsScalarOnly", () => {
  it("permits RAND and RANDBETWEEN calls among cells, numbers, operators and brackets", () => {
    ["RAND()<0.5", "RAND()", "-RAND()", "rand() < 0.5", "RANDBETWEEN(1,100)>50", "RANDBETWEEN(1,$A$3)>1", "(RAND()+A1)*2>=1", "RAND()<>0.5", "RAND()%"].forEach(
      (decider) => assert.equal(drawsScalarOnly(decider), true, decider),
    );
  });

  it("refuses anything that may answer a table or is not listed", () => {
    [
      "",
      "SORT(RAND())>0.5",
      "RANDARRAY(1)<0.5",
      "SEQUENCE(2,1,RAND())>0.5",
      "RAND()<A1:A2",
      "RAND()<{0.5}",
      "RAND()<S!A1",
      "RAND()<'S'!A1",
      "RAND()<x",
      'RAND()<"a"',
      "RAND()<TRUE",
      "LET(x,RAND(),x)<0.5",
      "ABS(RAND())<0.5",
      "RAND()<#N/A",
      "RAND()&1",
      "@RAND()",
    ].forEach((decider) => assert.equal(drawsScalarOnly(decider), false, decider));
  });
});
