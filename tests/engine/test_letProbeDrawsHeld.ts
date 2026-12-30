// A LET the union reading probes draws each leading direct draw once (letDrawsHeld.ts): the probe and the LET read the
// value held for it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bindsDrawFirst, letWithLeadingDrawsHeld, type DrawHolding } from "../../src/engine/letDrawsHeld.ts";
import { askedCalls } from "../../src/engine/unionArguments.ts";
import { holdsTable, withHoldingScope } from "../../src/engine/functions/let-lambda.ts";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const SCRIPT = [0.3, 0.8, 0.1];
const LAST_DRAW = 0.7;
type Case = readonly [string, unknown, number];
const drawnBelow = (formula: string): { answer: unknown; draws: number } => withScriptedDraws(SCRIPT, () => answer(`=${formula}`));
const assertCases = (cases: readonly Case[]): void =>
  cases.forEach(([formula, expected, draws]) => assert.deepEqual(drawnBelow(formula), { answer: expected, draws }, formula));

describe("a LET the union reading probes and that answers no union", () => {
  it("draws its leading direct draws once, in the order written", () => {
    assertCases([
      ["SUM(LET(v,RAND(),IF(TRUE,SUM((A1,B1))*v,(A1,B1))))", 0.8999999999999999, 1],
      ["SUM(LET(v,RAND(),w,RAND(),IF(TRUE,v+w,(A1,B1))))", 1.1, 2],
      // A draw naming an earlier binding is LET's own, read with the value held for that binding.
      ["SUM(LET(v,RAND(),w,RANDBETWEEN(1,v+1),IF(TRUE,v+w,(A1,B1))))", 1.3, 3],
      ["SUM(LET(r,A1:B1,v,RAND(),IF(TRUE,SUM(r)*v,(A1,B1))))", 0.8999999999999999, 1],
      ["SUM(LET(v,RAND(),t,{1,2},IF(TRUE,SUM(t)*v,(A1,B1))))", 0.8999999999999999, 1],
      ["ROWS(LET(v,RAND(),IF(TRUE,A11,(A1,B1))))", 1, 1],
      ["ISREF(LET(v,RAND(),IF(TRUE,A11,(A1,B1))))", false, 1],
      // A held draw keeps LET's reading: one value marked as such, a table of one draw a table.
      ["SUM(LET(t,RAND(),IF(TRUE,ROWS(SWITCH(t,0,{1;2;3},{1;2})),(A1,B1))))", 2, 1],
      ["SUM(LET(v,RANDARRAY(1,1),IF(TRUE,TYPE(v),(A1,B1))))", 64, 1],
      // The run stops after a table of one draw, which the probe writes in as one value, and after an error.
      ["SUM(LET(v,RANDARRAY(1,1),w,RAND(),IF(TRUE,w,(A1,B1))))", 0.8, 3],
      ["SUM(LET(v,RANDARRAY(1,1),w,RANDBETWEEN(TYPE(v),TYPE(v)),IF(w=1,(A1,B1),(A2,B2))))", 3, 2],
      ["SUM(LET(v,RANDARRAY(1,1),w,RANDBETWEEN(TYPE(v),TYPE(v)),IF(TRUE,w,(A1,B1))))", 64, 3],
      ["SUM(LET(v,RANDBETWEEN(2,1),w,RAND(),IF(TRUE,w,(A1,B1))))", 0.3, 2],
      // A draw past that error is LET's own, after the draw written before the LET.
      ["RAND()-SUM(LET(v,RANDBETWEEN(2,1),w,RAND(),IF(TRUE,w,(A1,B1))))", -0.5, 3],
    ]);
  });

  it("draws each LET spelled alike for itself, and a draw written before it first", () => {
    assertCases([
      ["SUM(LET(v,RAND(),IF(TRUE,v,(A1,B1))),LET(v,RAND(),IF(TRUE,v,(A1,B1))))", 1.1, 2],
      ["RAND()+SUM(LET(v,RAND(),IF(TRUE,v,(A1,B1))))", 1.1, 2],
      ["SUM(LET(v,RAND(),IF(v<0.5,(A1,B1),A2)))", 3, 1],
      ["SUM(LET(v,RAND(),IF(TRUE,v,(A1,B1))))-SUM(LET(w,RAND(),IF(TRUE,2*w,(A1,B1))))", -1.3, 2],
      ["RAND()-SUM(LET(v,RAND(),IF(TRUE,v,(A1,B1))))", 0.5, 2],
    ]);
  });

  it("draws as the union reading reaches each LET, after the formula's references are resolved", () => {
    assertCases([
      ["SUM(LET(x,RAND()*1,IF(x<0.5,(A1,B1),(A2,B2))),LET(v,RAND(),IF(v<0.5,(A1,B1),(A3,B3))))", 46, 2],
      ["SUM(LET(t,RAND(),x,RAND()*1,IF(x<0.5,(A1,B1),(A2,B2))),LET(v,RAND(),IF(v<0.5,(A1,B1),(A3,B3))))", 26, 3],
      ["SUM(LET(v,RAND(),IF(TRUE,(A1,B1),A1)),A1:IF(RAND()<0.5,A2,A3))", 15, 2],
      ["SUM(LET(v,RAND(),IF(TRUE,(A1,B1),A1)),A1:IFERROR(NA(),A3))", "#VALUE!", 1],
      // Too many arguments: read as OFFSET reads the value held, as `OFFSET(A1,0,0,1,1,1)` is.
      ["SUM(OFFSET(A1,0,0,1,1,LET(v,RAND(),IF(TRUE,1,(A1,B1)))))", "#VALUE!", 1],
    ]);
    const aliasing = "SUM(LET(r,A1:B1,v,RAND(),s,r,w,RAND(),IF(TRUE,w,(A1,B1))),LET(x,RAND(),IF(x<0.5,(A1,B1),(A3,B3))))";
    assert.deepEqual(
      withScriptedDraws([...SCRIPT, LAST_DRAW], () => answer(`=${aliasing}`)),
      { answer: 43.1, draws: 3 },
    );
  });
});

describe("a LET whose run stops ahead of a draw", () => {
  it("is read as before", () => {
    assertCases([
      ["SUM(LET(x,INDEX(A1:B1,1,2),v,RAND(),IF(TRUE,x*v,(A1,B1))))", 1.6, 2],
      ["SUM(LET(v,RAND()*2,IF(TRUE,v,(A1,B1))))", 1.6, 2],
      ["SUM(LET(u,(A1,B1),s,u,v,RAND(),IF(TRUE,v,(A1,B1))))", 0.8, 2],
      // A LET spelled apart from its bracket, or in brackets of its own, is read as written.
      ["ROWS(LET (v,RAND(),IF(TRUE,42,(A1,B1))))", "#NAME?", 2],
      ["SUM((LET(v,RAND(),IF(TRUE,v,(A1,B1)))))", 0.8, 2],
      // A LAMBDA, or a binding naming an earlier one, is read as the probe and LET each read it.
      ["SUM(LET(f,LAMBDA(q,q*2),v,RAND(),IF(TRUE,f(v),(A1,B1))))", 1.6, 2],
      ["SUM(LET(LAMBDA,LAMBDA(a,b,RAND()),f,LAMBDA(q,q),w,RAND(),IF(w<0.5,(A1,B1),(A2,B2))))", 23, 2],
      ["SUM(LET(r,A1,f,LAMBDA(x,r+x),w,RANDBETWEEN(LET(r,10,f(1)),LET(r,10,f(1))),IF(w=2,(A1,B1),(A2,B2))))", 3, 1],
      ["SUM(LET(r,A1,f,LAMBDA(x,r+x),w,RANDBETWEEN(LET(r,10,f(1)),LET(r,10,f(1))),IF(TRUE,w,(A1,B1))))", 2, 2],
      ["SUM(LET(r,A1:B1,w,RANDBETWEEN(SUM(r:B2),SUM(r:B2)),IF(w>0,(A1,B1),(A2,B2))))", 23, 1],
      ["SUM(LET(r,A1:B2,w,RANDBETWEEN(SUM(A1:r),SUM(A1:r)),IF(w>0,(A1,B1),(A2,B2))))", 23, 1],
      ["SUM(LET(f,LAMBDA(q,q),g,f,v,RAND(),IF(TRUE,v,(A1,B1))))", 0.8, 2],
      ["LET(t,LET(v,RAND(),IF(TRUE,v,(A1,B1))),t)", 0.8, 2],
      ["SUM(IF(TRUE,LET(v,RAND(),IF(TRUE,v,(A1,B1))),0))", 0.8, 2],
      // Where no union is looked for, and where a missing sheet keeps the formula's reading, the draw is LET's own.
      ["RAND()+SUM(LET(v,RAND(),SUM((A1,B1))*v))", 2.7, 2],
      ["SUM(LET(v,RAND(),IF(TRUE,v,(A1,Missing!B1))))", 0.8, 2],
    ]);
  });
});

const DRAW = /^\s*(?:RAND|RANDBETWEEN)\(.*\)\s*$/i;
const holding = (readsOn = true): DrawHolding & { held: string[] } => {
  const held: string[] = [];
  return { held, isDirectDraw: (text) => DRAW.test(text), hold: (written) => (held.push(written), { text: `H${held.length}`, readsOn }) };
};

// main's answer, the probe and LET each drawing the sampler from the cell's stream ahead of the sibling RAND.
const RAND_AFTER_TWO_SAMPLES = 0.15854852250777185;

describe("a draw whose arguments may sample the cell's stream", () => {
  it("is LET's own, read as before", () => {
    ["MAP({2},{1},SAMPLE)", "LET(MAX,SAMPLE,MAX(A1:A2,1))", "LET(x,SAMPLE(A1:A2,1),SAMPLE,1,x)"].forEach((inner) => {
      const formula = `=SUM(LET(v,RANDBETWEEN(1,SUM(${inner})),IF(TRUE,0,(A1,B1))),RAND())`;
      assert.equal(answer(formula), RAND_AFTER_TWO_SAMPLES, formula);
    });
  });
});

describe("letWithLeadingDrawsHeld", () => {
  it("holds each leading draw naming no earlier binding, and passes a reference or a union", () => {
    const cases: readonly (readonly [string, string, string[]])[] = [
      ["LET(v,RAND(),v)", "LET(v,H1,v)", ["RAND()"]],
      [" let(v,RAND(),w,RANDBETWEEN(1,2),v+w)", "LET(v,H1,w,H2,v+w)", ["RAND()", "RANDBETWEEN(1,2)"]],
      ["LET(v,RAND(),w,RANDBETWEEN(1,v),v+w)", "LET(v,H1,w,RANDBETWEEN(1,v),v+w)", ["RAND()"]],
      ["LET(r,A1:B1,u,(A1,B1),v,RAND(),v)", "LET(r,A1:B1,u,(A1,B1),v,H1,v)", ["RAND()"]],
      ["LET(v,RAND(),t,{1,2},w,RAND(),v)", "LET(v,H1,t,{1,2},w,RAND(),v)", ["RAND()"]],
      ["LET(r,A1:B1,v,RAND(),s,r,w,RAND(),w)", "LET(r,A1:B1,v,H1,s,r,w,RAND(),w)", ["RAND()"]],
    ];
    cases.forEach(([text, expected, held]) => {
      const fake = holding();
      assert.equal(letWithLeadingDrawsHeld(text, fake), expected, text);
      assert.deepEqual(fake.held, held, text);
    });
  });

  it("stops after a draw whose value the probe does not write in", () => {
    const fake = holding(false);
    assert.equal(letWithLeadingDrawsHeld("LET(v,RAND(),w,RAND(),v)", fake), "LET(v,H1,w,RAND(),v)");
    assert.deepEqual(fake.held, ["RAND()"]);
  });

  it("is null, holding nothing, for no LET, a malformed one, or one binding no draw first", () => {
    ["SUM(RAND())", "LET(v,RAND())", "LET(v,RAND(),w,v)x", "LET(1v,RAND(),v)", "LET(A1,RAND(),A1)", "LET(t,{1},v,RAND(),v)", "LET(v,RAND()*2,v)", ""]
      .concat(["LET(r,A1:B1,s,r,v,RAND(),v)", "LET(u,(A1,B1),s,u,v,RAND(),v)", "LET(f,LAMBDA(q,q),g,f,v,RAND(),v)", "LET(f,LAMBDA(q,q),v,RAND(),v)"])
      .concat(["LET(r,A1,v,RANDBETWEEN(1,r),v)", "LET(RAND,A1,v,RAND(),v)", "LET(LAMBDA,LAMBDA(a,b,RAND()),f,LAMBDA(q,q),w,RAND(),w)"])
      .concat(["LET (v,RAND(),v)", "(LET(v,RAND(),v))"])
      .concat(["LET(r,A1,v,RANDBETWEEN(1,SUM(A1:r)),v)", "LET(r,A1,v,RANDBETWEEN(1,r!A1),v)", 'LET(r,A1,v,RANDBETWEEN(1,LEN("r")),v)'])
      .forEach((text) => {
        const fake = holding();
        assert.equal(letWithLeadingDrawsHeld(text, fake), null, text);
        assert.deepEqual(fake.held, [], text);
      });
  });

  it("agrees with bindsDrawFirst on whether anything is held", () => {
    const texts = [
      "LET(v,RAND(),v)",
      "LET(r,A1,v,RAND(),v)",
      "LET(t,{1},v,RAND(),v)",
      "LET(v,RAND()*2,v)",
      "IF(TRUE,LET(v,RAND(),v))",
      "LET(r,A1,s,B1,s)",
    ].concat(["LET(u,(A1,B1),s,u,v,RAND(),v)", "LET(f,LAMBDA(q,q),g,f,v,RAND(),v)"]);
    texts.forEach((text) =>
      assert.equal(
        bindsDrawFirst(text, (written) => DRAW.test(written)),
        letWithLeadingDrawsHeld(text, holding()) !== null,
        text,
      ),
    );
  });
});

describe("the calls the union reading asks about", () => {
  it("are each whole argument holding a union, unions themselves aside", () => {
    assert.deepEqual(askedCalls("=SUM(LET(v,1,IF(v,(A1,B1),A2)),(A1,B1),IF(TRUE,A1,B1))+ROWS(IF(c,(A1,B1),A2))"), [
      "LET(v,1,IF(v,(A1,B1),A2))",
      "IF(c,(A1,B1),A2)",
    ]);
    assert.deepEqual(askedCalls("=LET(v,1,IF(v,(A1,B1),A2))"), []);
  });
});

/** The number of the next value held, as the text standing for it writes it. */
function nextHeldNumber(): number {
  const held = { text: "" };
  withHoldingScope((hold) => ((held.text = hold(0)), 0));
  return Number(/\d+/.exec(held.text)?.[0]);
}

describe("the draws a probed LET holds", () => {
  it("are released once the formula is answered", () => {
    const before = nextHeldNumber();
    assert.deepEqual(drawnBelow("SUM(LET(v,RANDARRAY(1,1),IF(TRUE,TYPE(v),(A1,B1))))"), { answer: 64, draws: 1 });
    const after = nextHeldNumber();
    const heldBetween = Array.from({ length: after - before - 1 }, (_, place) => `LET.VALUE(${before + place + 1})`);
    assert.ok(heldBetween.length > 0);
    // The draw is a table of one value, so a number still holding it would hold a table.
    assert.deepEqual(heldBetween.filter(holdsTable), []);
  });
});
