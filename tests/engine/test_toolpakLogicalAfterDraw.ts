// An Analysis ToolPak function refuses a logical in a number place even when an earlier argument draws: in each scalar
// call (after any lifting over arrays) the drawing argument is read once ahead, kept for the call, and the scan goes on,
// as for the same argument bound by LET (#228). Computed arrays in array places are not read ahead.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { drawnArgumentKeys, keepsDrawnArgument } from "../../src/engine/computedRangeReads.ts";

const SEPARATOR = "|";
const DRAWS_SEEN = 40;
const FIRST_DRAWS = String(answer(`=${Array.from({ length: DRAWS_SEEN }, () => "RAND()").join(`&"${SEPARATOR}"&`)}`)).split(SEPARATOR);

/** What `formula` (no `=`) answers, and the draw a RAND() after it takes, read past an error the formula answers. */
function measured(formula: string): [unknown, number] {
  const written = String(answer(`=ISERROR(${formula})&"${SEPARATOR}"&RAND()`));
  const draw = FIRST_DRAWS.indexOf(written.slice(written.lastIndexOf(SEPARATOR) + 1));
  assert.ok(draw >= 0, `the draw after ${formula} is among the first ${DRAWS_SEEN}`);
  return [answer(`=${formula}`), draw];
}

const DRAWING = ["RAND()*100", "ROWS(RANDARRAY(3))", "RANDBETWEEN(1,9)", "RAND()/0", "SUM(RANDARRAY(2))"];
// A LET argument binding a draw, its own names values the call reads (#708).
const LET_DRAWING = ["LET(f,RANDARRAY(3),ROWS(f))", "LET(f,RAND(),f*100)", "LET(f,RAND(),3)", "LET(f,RAND(),1/0)", "LET(f,LHS(1,3),ROWS(f))"];
// `$` is the drawing argument; each logical sits in a place taking a number, but WORKDAY.INTL's weekend, which takes one.
const CALLS = ["EDATE($,TRUE)", "EDATE($,1)", "EOMONTH($,FALSE)", "WORKDAY.INTL($,1,TRUE)", "NETWORKDAYS($,TRUE)", "CUMIPMT($,10,1000,1,1,TRUE)"];

describe("a ToolPak function after a drawing argument", () => {
  it("answers and draws as the argument bound by LET", () => {
    CALLS.forEach((call) =>
      [...DRAWING, ...LET_DRAWING].forEach((draw) => {
        const formula = call.replace("$", draw);
        assert.deepEqual(measured(formula), measured(`LET(v_1,${draw},${call.replace("$", "v_1")})`), formula);
      }),
    );
  });

  it("refuses the logical after one draw, and answers a number place as before", () => {
    assert.deepEqual(measured("EDATE(ROWS(RANDARRAY(3)),TRUE)"), [answer("=EDATE(3,TRUE)"), 1]);
    assert.deepEqual(measured("EDATE(ROWS(RANDARRAY(3)),1)"), [answer("=EDATE(3,1)"), 1]);
  });

  it("refuses the logical after a LET argument binding a draw or the clock (#708)", () => {
    const refused = answer("=EDATE(3,TRUE)");
    assert.deepEqual(measured("EDATE(LET(f,RANDARRAY(3),ROWS(f)),TRUE)"), [refused, 1]);
    assert.deepEqual(measured("EDATE(LET(f,RAND(),3),TRUE)"), [refused, 1]);
    assert.deepEqual(measured("EDATE(LET(f,RAND(),TRUE),1)"), [refused, 1]);
    assert.deepEqual(measured("EDATE(LET(f,NOW(),3),TRUE)"), [refused, 0]);
    assert.deepEqual(measured("EDATE(LET(f,RAND(),1/0),TRUE)"), [answer("=1/0"), 1]);
    assert.deepEqual(measured("EDATE(LET(f,RAND(),3),1)"), [answer("=EDATE(3,1)"), 1]);
  });
});

describe("a whole LET argument of a ToolPak function (#708)", () => {
  it("keeps a whole LET argument's names as values only for a ToolPak function", () => {
    assert.equal(drawnArgumentKeys("EDATE", ["LET(f,RAND(),3)", "TRUE"]).size, 1);
    assert.equal(drawnArgumentKeys("EDATE", ["(LET(f,RAND(),3))", "TRUE"]).size, 1);
    assert.equal(drawnArgumentKeys("SUM", ["LET(f,RAND(),3)"]).size, 0);
    assert.equal(drawnArgumentKeys("EDATE", ["LET(f,RAND(),3)+1", "TRUE"]).size, 0);
  });

  it("keeps it only where its siblings neither draw nor hand a callback (#708 reviews 5 and 6)", () => {
    const letKept = (name: string, args: readonly string[]): boolean => [...drawnArgumentKeys(name, args).keys()].some((key) => key.includes("LET("));
    const drawing = "LET(f,RAND(),INT(f*100))";
    ["IF(FALSE,REDUCE(1,2,RANDBETWEEN),3)", "IF(TRUE,REDUCE(1,2,RANDBETWEEN),0)+0", "REDUCE(1,2,RANDBETWEEN)", "RAND()>0", "RAND()*100"].forEach((sibling) => {
      assert.equal(letKept("COMPLEX", [sibling, drawing]), false, sibling);
      // A sibling handing no callback lets main's rule keep the argument whole already; only a helper vetoes it.
      assert.equal(keepsDrawnArgument("EDATE", [drawing, sibling], drawing), !sibling.includes("REDUCE"), sibling);
    });
    assert.equal(keepsDrawnArgument("EDATE", [drawing, "LET(g,1,TRUE)"], drawing), true);
    assert.equal(keepsDrawnArgument("EDATE", [drawing, "LET(g,RAND(),TRUE)"], drawing), false);
    assert.equal(keepsDrawnArgument("SUM", ["RAND()", "LET(g,1,2)"], "RAND()"), false);
  });

  it("refuses a logical beside a whole LET argument that draws nothing, reading each draw once (#708 review 2)", () => {
    const refused = answer("=EDATE(3,TRUE)");
    const sibling = "COUPNUM(LET(g,1,45000),46000,3,$)";
    ["IFERROR($c,RAND())", "$c"].forEach((shape) => {
      const formula = shape.replace("$c", sibling).replace("$", "LET(f,RAND(),3)");
      const bound = `LET(v_1,LET(f,RAND(),3),${shape.replace("$c", sibling).replace("$", "v_1")})`;
      assert.deepEqual(measured(formula), measured(bound), formula);
    });
    const drawnBeside = "COUPNUM(LET(f,1,3),46000,3,$)";
    assert.deepEqual(measured(drawnBeside.replace("$", "RANDARRAY(1)+0")), measured(`LET(v_1,RANDARRAY(1)+0,${drawnBeside.replace("$", "v_1")})`));
    assert.deepEqual(measured("WORKDAY(LET(f,RAND(),3),TRUE,LET(g,1,2))"), [refused, 1]);
  });

  it("reads a LET inside a larger argument as before, once (#708 review 1)", () => {
    ["COUPNUM(45000,46000,3,$)", "IFERROR(COUPNUM(45000,46000,3,$),RAND())"].forEach((call) =>
      ["LET(f,RAND(),3)+1", "1/(LET(f,RAND(),f)>0.5)"].forEach((draw) =>
        assert.deepEqual(measured(call.replace("$", draw)), measured(`LET(v_1,${draw},${call.replace("$", "v_1")})`), call.replace("$", draw)),
      ),
    );
  });
});

describe("a ToolPak function whose handler or refusal stops early", () => {
  it("draws the argument as LET does even where the handler would fail on an earlier value", () => {
    ["COUPNUM(45000,46000,3,$)", 'CONVERT("x","m",$)'].forEach((call) =>
      ["RAND()", "RAND()>0"].forEach((draw) =>
        assert.deepEqual(measured(call.replace("$", draw)), measured(`LET(v_1,${draw},${call.replace("$", "v_1")})`), call),
      ),
    );
  });

  // LET binds its names first, so its form draws here; the call reads no further than the logical.
  it("refuses a logical ahead of the drawing argument without drawing it", () => {
    DRAWING.forEach((draw) => assert.deepEqual(measured(`EDATE(TRUE,${draw})`), [answer("=EDATE(TRUE,1)"), 0], draw));
  });
});
