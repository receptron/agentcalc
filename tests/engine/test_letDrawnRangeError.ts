// A LET binding a draw, written whole at a range place, is read once and fails the call with the error it answers, as
// the same LET drawing nothing does, for the LET shapes computedRangeReads.ts permits.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer, engineValues } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { functionRegistry } from "../../src/engine/registry.ts";

/** RAND's answers in turn. */
const SCRIPT = [0.3, 0.8, 0.6];

/** What `formula` (no `=`) answers on passedReferenceSheet, RAND answering SCRIPT, and the draws that one run took. */
const measured = (formula: string): [unknown, number] => {
  const { answer: answered, draws } = withScriptedDraws(SCRIPT, () => answer(`=${formula}`));
  return [answered, draws];
};

/** `formula` with its draw replaced by a call answering the script's first value. */
const drawless = (formula: string): string => formula.replaceAll("RAND()", "ABS(0.3)");

// Enough of the stream to find the draw after a sampler read twice, and that draw on main.
// Main's answers and draws for a LET after an earlier drawing range at the call's first place.
const SETTLED_FIRST: readonly (readonly [string, unknown, number])[] = [
  ["SUMIF(RAND(),1,LET(x,RAND(),IF(x>0.5,NA(),7)))", 0, 2],
  ["AVERAGEIF(RAND(),1,LET(x,RAND(),IF(x>0.5,NA(),7)))", "#DIV/0!", 2],
  ["COUNTIFS(RAND(),1,LET(x,RAND(),x/0),1)", "#VALUE!", 2],
  ["XLOOKUP(1,RANDBETWEEN(1,2),LET(x,RAND(),x/0))", "#DIV/0!", 5],
  ["LOOKUP(1,RAND(),LET(x,RAND(),x/0))", "#DIV/0!", 2],
];

const STREAM_DRAWS_SEEN = 10;
const SAMPLED_DRAW_AFTER = 2;
// A sampler read twice, as on main.
const SAMPLER_CALLS = 2;

// A clock reading, then the next day's.
const CLOCK_SCRIPT = [45000, 45001];

// Brackets far past the depth permittedValueLet.ts reads.
const DEEP = 2000;

const LETS = [
  "LET(x,RAND(),x)",
  "LET(x,RAND(),x/0)",
  "LET(x,RAND(),IF(x<2,NA(),1))",
  "LET(x,RAND(),{1;2}*x)",
  "LET(x,RAND(),y,{1,2},x/0)",
  "LET(x,RAND(),y,x*2,y/0)",
  "LET(x,RAND(),SUM(x,1)/0)",
  "LET(x,RAND(),LOG10(x)/0)",
  "LET(x,RAND(),1E3*x/0)",
  "LET(x,RAND(),IF(x,#DIV/0!,1))",
  "LET(x,RAND(),LET(y,x,y/0))",
  // A LAMBDA called where it is written is its body before the call reads the LET (`((1))` here), no callback.
  "LET(x,RAND(),IF(x,x/0,#N/A/LAMBDA(v,v)(1)))",
];
// Selected range readers; ARG marks the range place the LET is written at.
const ARG = "@ARG@";
const CALLERS = [
  `COUNTIF(${ARG},"<1")`,
  `SUMIF(${ARG},"<1")`,
  `AVERAGEIF(${ARG},"<1")`,
  `COUNTIFS(${ARG},"<1")`,
  `SUMIFS(A1:A2,${ARG},"<1")`,
  `MATCH(1,${ARG},0)`,
  `LOOKUP(1,${ARG})`,
  `COUNTBLANK(${ARG})`,
];

describe("a LET binding a draw at a range place", () => {
  it("answers as the same LET drawing nothing, drawing once", () => {
    const formulas = LETS.flatMap((written) => CALLERS.map((caller) => caller.replace(ARG, written)));
    const differing = formulas.filter((formula) => {
      const [answered, draws] = measured(formula);
      return JSON.stringify(answered) !== JSON.stringify(measured(drawless(formula))[0]) || draws !== 1;
    });
    assert.deepEqual(differing, []);
  });

  it("answers the issue's rows", () => {
    assert.deepEqual(measured("COUNTIF(LET(x,RAND(),x/0),1)"), ["#DIV/0!", 1]);
    assert.deepEqual(measured("SUMIF(LET(x,RAND(),x/0),1)"), ["#DIV/0!", 1]);
  });

  // The evaluator reads `%`, a unary `+` and TRUE as their values before the call: the call is still the cell's.
  it("fails the call where the formula is rewritten before it is read", () => {
    ["COUNTIF(LET(x,RAND(),x%/0),1)", "COUNTIF(LET(x,RAND(),+x/0),1)", "COUNTIF(LET(x,RAND(),x/0),TRUE)", "COUNTIF(LET(x,RAND(),x/0),+1)"]
      .concat(["COUNTIF(LET(x,RAND(),x/0),1%)"])
      .forEach((formula) => assert.deepEqual(measured(formula), ["#DIV/0!", 1], formula));
  });

  // An empty place the call drops, or a reference read before the call (`INDEX(A1:A2,1)` read as A1).
  it("fails the call where its arguments are read before it", () => {
    const L = "LET(x,RAND(),x/0)";
    [`SUMIF(${L},1,)`, `AVERAGEIF(${L},1,)`, `XLOOKUP(1,${L},A1,)`, `LOOKUP(1,${L},)`, `XMATCH(1,${L},)`]
      .concat([`SUMIF(${L},1,INDEX(A1:A2,1))`, `XLOOKUP(1,${L},INDEX(A1:A2,1))`, `COUNTIF(${L},INDEX(A1:A2,1))`, `COUNTIF(${L},IF(1,A1,A2))`])
      .forEach((formula) => assert.deepEqual(measured(formula), ["#DIV/0!", 1], formula));
  });

  // A choice decided by the clock or a draw is held ahead of the rest, which is then read as the cell's formula.
  it("fails the call beside a choice decided ahead of it", () => {
    const L = "LET(x,RAND(),x/0)";
    [`SUMIF(${L},IF(NOW()>0,A1,A2))`, `COUNTIF(${L},IF(NOW()>0,A1,A2))`, `SUMIF(${L},IF(TODAY()>0,A1,A2))`, `SUMIF(${L},1,IF(NOW()>0,A1,A2))`].forEach(
      (formula) => assert.deepEqual(measured(formula), ["#DIV/0!", 1], formula),
    );
    // The held decision draws first, so the LET's x is the second draw (0.8): reversed, it would answer a sum.
    assert.deepEqual(measured("SUMIF(LET(x,RAND(),IF(x>0.5,NA(),1)),IF(RAND(),A1,A2))"), ["#N/A", 2]);
    assert.deepEqual(measured(`SUMIF(${L},CHOOSE(RANDBETWEEN(1,2),A1,A2))`), ["#DIV/0!", 2]);
  });

  // A one-element array read as its value restarts the call over it; two elements lift it, each read on its own.
  it("fails the call where a one-element array is read as its value", () => {
    assert.deepEqual(measured("MATCH({1},LET(x,RAND(),x/0),ABS(0))"), ["#DIV/0!", 1]);
    assert.deepEqual(measured("MATCH({1,2},LET(x,RAND(),x/0),ABS(0))"), ["#N/A", 2]);
  });

  // SCRIPT's first draw is below its second, and the inner x is the outer one plus one.
  it("binds draws in written order and an inner LET's own name", () => {
    assert.deepEqual(measured("COUNTIF(LET(x,RAND(),y,RAND(),IF(x<y,NA(),0)),1)"), ["#N/A", 2]);
    assert.deepEqual(measured("COUNTIF(LET(x,RAND(),LET(x,x+1,IF(x>1,NA(),0))),1)"), ["#N/A", 1]);
  });

  it("fails the call padded with spaces as written alone", () => {
    ["SUMIF(LET(x,RAND(),x/0),1) ", " COUNTIF(LET(x,RAND(),x/0),1)", "COUNTIF(LET(x,RAND(),x/0),1) ", "MATCH({1},LET(x,RAND(),x/0),ABS(0)) "].forEach(
      (formula) => assert.deepEqual(measured(formula), ["#DIV/0!", 1], JSON.stringify(formula)),
    );
  });

  // A written criterion leaves the LET the call's one drawing argument, however late its place.
  it("fails the call at a later place when no earlier argument draws", () => {
    assert.deepEqual(measured("SUMIF(A1,2,LET(x,RAND(),IF(x<0.5,NA(),7)))"), ["#N/A", 1]);
    assert.deepEqual(measured("AVERAGEIF(A1,2,LET(x,RAND(),IF(x<0.5,NA(),7)))"), ["#N/A", 1]);
  });

  // Main's answer: a LET is kept only as the call's one drawing argument.
  it("is read as before beside a later drawing argument", () => {
    assert.deepEqual(measured("COUNTIF(LET(x,RAND(),x/0),RAND())"), [0, 2]);
  });

  it("draws by RANDBETWEEN or RANDARRAY as by RAND", () => {
    assert.deepEqual(measured("COUNTIF(LET(x,RANDBETWEEN(1,2),x/0),1)"), ["#DIV/0!", 1]);
    assert.deepEqual(measured("COUNTIF(LET(x,RANDARRAY(1,1),x/0),1)"), ["#DIV/0!", 1]);
  });

  // A later draw has the cell's formula read in pieces, so the call cannot be told from one read again: main's answer.
  it("is read as before beside a later draw", () => {
    assert.deepEqual(measured("COUNTIF(LET(x,RAND(),x/0),1)&RAND()"), ["00.8", 2]);
  });
});

describe("a LET at a lookup's table place", () => {
  // Main's answers: a LET is kept only as the call's one drawing argument.
  it("reads a lookup with a later drawing option as before", () => {
    const LET_RANGE = "LET(x,RAND(),x/0)";
    [
      `MATCH(1,${LET_RANGE},RAND()+NA())`,
      `XMATCH(1,${LET_RANGE},RAND()+NA())`,
      `XMATCH(1,${LET_RANGE},0,RAND()+NA())`,
      `VLOOKUP(1,${LET_RANGE},RAND()+NA())`,
      `VLOOKUP(1,${LET_RANGE},1,RAND()+NA())`,
      `HLOOKUP(1,${LET_RANGE},RAND()+NA())`,
      `HLOOKUP(1,${LET_RANGE},1,RAND()+NA())`,
    ].forEach((formula) => assert.deepEqual(measured(formula), ["#N/A", 2], formula));
  });

  // Main's answer: a drawing table other than a LET keeps the lookup's own order.
  it("leaves a lookup over another drawing table as before", () => {
    assert.deepEqual(measured("MATCH(1,IF(RAND()>0,1/0,{1;2}),RAND()+NA())"), ["#N/A", 2]);
  });
});

describe("a LET at a lookup's table place that throws", () => {
  // Main's answers: a LET is kept only as the call's one drawing argument.
  it("reads the lookup with a later drawing option as before", () => {
    const THROWING = "LET(x,RAND(),ROUND(x))";
    [
      `MATCH(1,${THROWING},RAND()+NA())`,
      `XMATCH(1,${THROWING},RAND()+NA())`,
      `XMATCH(1,${THROWING},0,RAND()+NA())`,
      `VLOOKUP(1,${THROWING},RAND()+NA())`,
      `VLOOKUP(1,${THROWING},1,RAND()+NA())`,
      `HLOOKUP(1,${THROWING},RAND()+NA())`,
      `HLOOKUP(1,${THROWING},1,RAND()+NA())`,
    ].forEach((formula) => assert.deepEqual(measured(formula), ["#N/A", 2], formula));
  });
});

describe("a LET before a later argument drawing a table", () => {
  // Main's answers: the lift reads the later table, or a lifted MATCH its drawing match type (rewriting the call or not),
  // before the range, so the LET keeps its old reading.
  it("is read as before", () => {
    const DECIDING = "LET(x,RAND(),IF(x<0.5,NA(),1/0))";
    [
      [`MATCH(1,${DECIDING},RANDARRAY(1,1))`, "#N/A", 3],
      [`COUNTIF(${DECIDING},RANDARRAY(1,1))`, 0, 3],
      [`SUMIF(${DECIDING},RANDARRAY(1,1))`, 0, 4],
      [`COUNTIF(${DECIDING},RAND()+{1})`, 0, 2],
      [`INDEX(${DECIDING},RANDARRAY(1,1))`, "#N/A", 3],
      [`MATCH({1},${DECIDING},RAND())`, "#N/A", 2],
      [`MATCH({1},${DECIDING},INT(RAND()))`, "#N/A", 2],
      [`MATCH({1},${DECIDING},RAND()) `, "#N/A", 2],
      [`MATCH({1},${DECIDING},RAND()+Missing!A1)`, "#REF!", 3],
      [`MATCH({1},${DECIDING},RAND()+Missing!A1) `, "#REF!", 3],
      [`MATCH({1},${DECIDING},RAND()+NA()+DSUM(A1:B2,1,A1:B2))`, "#N/A", 3],
      [`MATCH({1},${DECIDING},RAND()+NA()+DSUM(A1:B2,1,A1:B2)) `, "#N/A", 3],
    ].forEach(([formula = "", expected, draws]) => assert.deepEqual(measured(String(formula)), [expected, draws], String(formula)));
  });
});

describe("a padded call", () => {
  it("reads a LET after an earlier drawing range as before, padded or not", () => {
    SETTLED_FIRST.forEach(([formula, answered, draws]) =>
      [` ${formula}`, `${formula} `].forEach((padded) => assert.deepEqual(measured(padded), [answered, draws], JSON.stringify(padded))),
    );
  });

  // A choice the cell decides ahead by a draw is held before any argument is read, so the LET stays its first draw.
  it("answers the LET's error after a held drawn decision, padded or not, drawing as main does", () => {
    const formula = "COUNTIFS(A1,IF(RAND(),A1,A2),LET(x,RAND(),IF(x>0.5,NA(),1)),1)";
    [formula, ` ${formula}`, `${formula} `].forEach((written) => assert.deepEqual(measured(written), ["#N/A", 2], JSON.stringify(written)));
  });

  // Only a padded call writing a LET it may keep is read unpadded: any other keeps main's padded reading.
  it("leaves a padded call writing no LET at a range place as before", () => {
    [
      ["IF(TRUE,LET(x,RAND(),x),Missing!A1) ", "#REF!", 0],
      ["LET(x,RAND(),IF(TRUE,x,Missing!A1)) ", "#REF!", 0],
      ["SUM(LET(x,RAND(),x/0)) ", "#DIV/0!", 1],
    ].forEach(([formula, answered, draws]) => assert.deepEqual(measured(String(formula)), [answered, draws], JSON.stringify(formula)));
  });

  // caughtMissingCells.ts reads the caught cell as its #REF!, so the call answers its fallback, padded or not.
  it("answers a padded IFERROR over a missing sheet's cell as over a cell holding its #REF!", () => {
    [
      ["IFERROR(Missing!A1,LET(x,RAND(),x)) ", SCRIPT[0], 1],
      ["IFERROR(Missing!A1,2) ", 2, 0],
    ].forEach(([formula, answered, draws]) => assert.deepEqual(measured(String(formula)), [answered, draws], JSON.stringify(formula)));
  });
});

describe("a LET read as before", () => {
  // Each answer and draw count is main's: a LET that may name a cell (whose error is no failure), one beside other
  // text, or one binding a built-in's spelling keeps the old reading.
  const AS_BEFORE: readonly (readonly [string, unknown, number])[] = [
    // Inside a call that may read it again, each read drawing anew.
    ["AGGREGATE(9,6,COUNTIF(LET(x,RAND(),IF(x>0.5,NA(),0)),1))", 0, 2],
    ["ABS(XLOOKUP(1,LET(x,RAND(),IF(x>0.5,NA(),0)),A1,0)+0)", 0, 4],
    ["SUMIF(XLOOKUP(1,LET(x,RAND(),IF(x>0.5,NA(),0)),A1,0),1)", 0, 4],
    // Beside an argument that may call back into the range, as a bare bound name may.
    ["COUNTIF(LET(x,RAND(),x/0),LET(y,1,y))", 0, 1],
    // After an earlier drawing argument, which a reader may read after the range.
    ["SUMIF(A1,1+INT(RAND()*2),LET(x,RAND(),IF(x<0.5,NA(),7)))", 0, 2],
    ["AVERAGEIF(A1,1+INT(RAND()*2),LET(x,RAND(),IF(x<0.5,NA(),7)))", "#DIV/0!", 2],
    // After an earlier drawing range, settled into a value before the LET is read.
    ...SETTLED_FIRST,
    ["COUNTIF(LET(x,E8,y,RAND(),x),1)", 0, 1],
    ["XLOOKUP(1,LET(x,E8,y,RAND(),x),A1)", "#N/A", 2],
    ['XLOOKUP(1,LET(x,INDIRECT("E8"),y,RAND(),x),A1)', "#N/A", 2],
    ["XLOOKUP(1,LET(x,'S'!E8,y,RAND(),x),A1)", "#N/A", 2],
    ["COUNTIF(LET(x,RAND(),x/0)+ABS(1),1)", 0, 1],
    ["COUNTIF(LET(x,RAND(),x/0)+1,1)", 0, 1],
    ["COUNTIF(LET(rand,RAND(),rand/0),1)", 0, 1],
    ["COUNTIF(LET(x,RAND(),IF(x,x/0,foo)),1)", 0, 1],
    ["COUNTIF(LET(x,RAND(),IF(x,x/0,LET(y,1,y)+y)),1)", 0, 1],
    ["COUNTIF(LET(x,RAND(),y,IF(x,x/0,z),z,1,y),1)", 0, 1],
    // A cell run into a number; a kept LET would draw once.
    ["XLOOKUP(1,LET(x,RAND(),1A1+x),A1,0)", 0, 2],
    ["XLOOKUP(1,LET(x,RAND(),.A2+x),A1,0)", 0, 2],
    // Main's 0 where the same LET drawing nothing is #VALUE!: a LET of an even argument count is not one it permits.
    ["COUNTIF(LET(x,RAND(),x,x),1)", 0, 0],
    ["COUNTIF(LET(x,RAND(),y,{1,z,2},IF(x,x/0,z)),1)", 0, 1],
    // A LET beside other text inside, which a range reader around it may read twice.
    ["COUNTIF(LET(x,ABS(LET(y,RAND(),y)+0),IF(x>0.5,NA(),0)),1)", 0, 2],
    ["COUNTIF(LET(x,IFERROR(COUNTIF(LET(y,RAND(),y/0)+1,1),1),1/x),2)", 0, 1],
    // A draw inside a value, which a range reader around the LET may read twice.
    ["COUNTIF(LET(x,ABS((LET(y,RAND(),y))%),IF(x>0.005,NA(),0)),1)", 0, 2],
    ["COUNTIF(LET(x,AGGREGATE(9,6,ABS(LET(y,RAND(),y))),IF(x>0.5,NA(),0)),1)", 0, 2],
    ["COUNTIF(LET(z,1,x,ABS(IF(z,RANDARRAY(1,1),0)+0),IF(x>0.5,NA(),0)),1)", 0, 2],
    // An error written before the LET, which blanking would hide.
    ["XLOOKUP(1,#N/A LET(x,RAND(),x),A1,0)", 0, 2],
    // A name spaced from its bracket is no call.
    ["XLOOKUP(1,LET(x,RAND(),LOG10 (1)),A1,0)", 0, 2],
    ["XLOOKUP(1,LET(x,RAND(),SUM (1)),A1,0)", 0, 2],
    // A lookup or reference function may read its argument as a reference.
    ["COUNTIF(LET(x,RAND(),x#),1)", 0, 1],
    ["COUNTIF(LET(x,RAND(),TRIMRANGE(1,x/0)),1)", 0, 1],
    // Brackets nested past the depth the reading permits.
    [`COUNTIF(LET(x,RAND(),IF(x,x/0,${"ABS(".repeat(DEEP)}1${")".repeat(DEEP)})),1)`, "#ERROR!", 1],
    // A call lifted over an array criterion, each element read on its own.
    ["COUNTIF(LET(x,RAND(),x/0),{1;2})", 0, 2],
    ["COUNTIF(LET(x,RAND(),IF(x,x/0,INDEX({1},1))),1)", 0, 1],
    ["COUNTIF(LET(x,RAND(),IF(x,x/0,OFFSET(1,0,0))),1)", 0, 1],
    ["COUNTIF(LET(x,RAND(),IF(x,x/0,#N/A/foo)),1)", 0, 1],
  ];
  it("answers and draws as main does", () => {
    const differing = AS_BEFORE.filter(([formula, answered, draws]) => JSON.stringify(measured(formula)) !== JSON.stringify([answered, draws]));
    assert.deepEqual(differing, []);
  });

  it("reads a draw a one-value name decides once, as the name's text written in place does", () => {
    [
      ["COUNTIF(LET(z,1,x,ABS(IF(z,RAND(),0)+0),IF(x>0.5,NA(),0)),1)", "COUNTIF(LET(x,ABS(IF(1,RAND(),0)+0),IF(x>0.5,NA(),0)),1)"],
      ["COUNTIF(LET(z,1,x,ABS(IF(z,RANDBETWEEN(1,100),0)+0),IF(x>50,NA(),0)),1)", "COUNTIF(LET(x,ABS(IF(1,RANDBETWEEN(1,100),0)+0),IF(x>50,NA(),0)),1)"],
    ].forEach(([bound = "", inPlace = ""]) => {
      assert.deepEqual(measured(bound), [0, 1], bound);
      assert.deepEqual(measured(bound), measured(inPlace), bound);
    });
  });
});

describe("a drawing LET outside a range place", () => {
  // AGGREGATE reads no range place, so a LET there keeps its own reading (test_aggregateDrawnTables.ts).
  it("is read as before", () => {
    assert.deepEqual(measured("SUM(LET(x,RAND(),x/0))"), ["#DIV/0!", 1]);
  });
});

describe("a name a LAMBDA binds", () => {
  // A LAMBDA's names are a callback's arguments, so such an argument is read as before.
  it("still reads as a callback", () => {
    assert.deepEqual(measured("COUNTIF(LET(x,RAND(),MAP({1},LAMBDA(v,v/0))),1)"), [0, 1]);
  });
});

/** The sheet's first stream draws, as a formula drawing nothing else sees them. */
const STREAM_DRAWS = String(answer(`=${Array.from({ length: STREAM_DRAWS_SEEN }, () => "RAND()").join('&"|"&')}`)).split("|");

/** What `formula` (no `=`) answers, and the stream draw a RAND() after it takes. */
function streamMeasured(formula: string): [unknown, number] {
  const written = String(answer(`=ISERROR(${formula})&"|"&RAND()`));
  return [answer(`=${formula}`), STREAM_DRAWS.indexOf(written.slice(written.lastIndexOf("|") + 1))];
}

describe("a LET naming a cell that holds an error", () => {
  // E8 holds =NA() on the engine's sheet: the cell's error is no failure of the LET, so the call reads as before.
  it("is read as before", () => {
    const formula = "COUNTIF(LET(x,E8,y,RAND(),x),1)";
    const { answer: answered, draws } = withScriptedDraws(SCRIPT, () => engineValues([formula]).get(formula));
    assert.deepEqual([answered, draws], [0, 1]);
  });
});

describe("a LET whose value calls a sampler", () => {
  // A sampler with its seed left out draws from the stream, which only a whole value of the LET may do; main's answers.
  it("is read as before", () => {
    assert.deepEqual(streamMeasured("COUNTIF(LET(z,1,x,ABS(IF(z,LHS(1,1),0)+0),IF(x<0.32,NA(),0)),1)"), [0, SAMPLED_DRAW_AFTER]);
    assert.deepEqual(streamMeasured('COUNTIF(LET(z,1,x,ABS(IF(z,RANDOM.DRAW("normal",{0,1},1),0)+0),IF(x<1.24,NA(),0)),1)'), [0, SAMPLED_DRAW_AFTER]);
  });

  // The call written alone: each read of the LET's value calls the sampler again.
  it("calls the sampler as before when the call is the cell's formula", () => {
    assert.deepEqual(counted("LHS", "COUNTIF(LET(z,1,x,ABS(IF(z,LHS(1,1),0)+0),IF(x<0.32,NA(),0)),1)"), [0, SAMPLER_CALLS]);
    assert.deepEqual(counted("RANDOM.DRAW", 'COUNTIF(LET(z,1,x,ABS(IF(z,RANDOM.DRAW("normal",{0,1},1),0)+0),IF(x<1.24,NA(),0)),1)'), [0, SAMPLER_CALLS]);
  });
});

/** What `formula` (no `=`) answers, and how many times the function `name` was called. */
function counted(name: string, formula: string): [unknown, number] {
  const called = functionRegistry.get(name);
  assert.ok(called !== undefined);
  const calls: number[] = [];
  functionRegistry.register({ ...called, handler: (args, context) => (calls.push(1), called.handler(args, context)) });
  try {
    return [answer(`=${formula}`), calls.length];
  } finally {
    functionRegistry.register(called);
  }
}

/** What `formula` (no `=`) answers while `name` answers `script` in turn, and how many times it was called. */
function withClock(name: string, script: readonly number[], formula: string): [unknown, number] {
  const clock = functionRegistry.get(name);
  assert.ok(clock !== undefined);
  const queue = [...script];
  const calls: number[] = [];
  functionRegistry.register({ ...clock, handler: () => (calls.push(1), queue.shift() ?? 0) });
  try {
    return [answer(`=${formula}`), calls.length];
  } finally {
    functionRegistry.register(clock);
  }
}

describe("a LET whose value reads the clock", () => {
  // A clock read again may answer the next day; main's answers with the clock turning between the reads.
  it("is read as before", () => {
    ["NOW", "TODAY"].forEach((name) =>
      assert.deepEqual(withClock(name, CLOCK_SCRIPT, `COUNTIF(LET(z,1,x,ABS(IF(z,${name}(),0)+0),IF(x>=${CLOCK_SCRIPT[1]},NA(),0)),1)`)[0], 0, name),
    );
  });
});

// The year the first date read sees, then the year every later read sees; and the serial of 1 January of the later.
const YEAR_SEEN_FIRST = 2024;
const YEAR_SEEN_LATER = 2025;
const LATER_NEW_YEAR_SERIAL = 45658;

/** What `formula` (no `=`) answers while the year turns after the first time a date reads it. */
function acrossNewYear(formula: string): unknown {
  const getFullYear = Date.prototype.getFullYear;
  const seen: number[] = [];
  Date.prototype.getFullYear = (): number => (seen.push(1) === 1 ? YEAR_SEEN_FIRST : YEAR_SEEN_LATER);
  try {
    return answer(`=${formula}`);
  } finally {
    Date.prototype.getFullYear = getFullYear;
  }
}

describe("a LET whose value writes text", () => {
  // Text may read as a date in the year a read sees, so a second read across the new year answers otherwise; main's.
  it("is read as before", () => {
    ['DATEVALUE("1/1")', 'ABS("1/1")', "ABS(1&CHAR(47)&1)", 'DATEPARSE("1/1","m/d")'].forEach((dated) =>
      assert.equal(acrossNewYear(`COUNTIF(LET(z,RAND(),x,ABS(IF(z,${dated},0)+0),IF(x>=${LATER_NEW_YEAR_SERIAL},NA(),0)),1)`), 0, dated),
    );
  });
});

describe("a LET at XLOOKUP's return array", () => {
  // A range place too: the value it picks is the LET's first draw, as drawless.
  it("answers the value the kept LET returns", () => {
    const formula = "XLOOKUP(1,A1,LET(x,RAND(),x),0)";
    assert.deepEqual(measured(formula), [measured(drawless(formula))[0], 1]);
    assert.deepEqual(measured(formula), [SCRIPT[0], 1]);
  });

  // Main's answer: a drawing return argument is another drawing argument.
  it("reads a drawing return argument as before", () => {
    ["XLOOKUP(0.3,LET(x,RAND(),x),RAND(),0)", "XLOOKUP(0.3,LET(x,RAND(),x),RAND(),0) "].forEach((formula) =>
      assert.deepEqual(measured(formula), [0, 2], JSON.stringify(formula)),
    );
  });
});
