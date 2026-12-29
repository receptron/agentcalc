// A choosing call whose deciding argument draws keeps the reference it chooses: the decision is drawn once and held, as
// LET holds the value it binds, so `ISBLANK(IF(RAND()<2,A11,A1))` is TRUE as `LET(t,RAND()<2,ISBLANK(IF(t,A11,A1)))` is
// (#228). XLOOKUP's unused if_not_found draws nothing while the reference it picks is read.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { decisionSpans, drawnDecision, topLevelCalls, withDecisionsHeld } from "../../src/engine/heldDecisions.ts";

/** RAND's answers in turn: a decision `RAND()<0.5` is TRUE, then FALSE, so two decisions taken in the other order differ. */
const SCRIPT = [0.3, 0.8, 0.6, 0.1, 0.9];

/** What `formula` (no `=`) answers on passedReferenceSheet, RAND answering SCRIPT, and the draws that one run took. */
const measured = (formula: string): [unknown, number] => {
  const { answer: answered, draws } = withScriptedDraws(SCRIPT, () => answer(`=${formula}`));
  return [answered, draws];
};

/** Two decisions, TRUE then FALSE, then B1's own draw, TRUE: B1 drawn ahead of the second decision turns both. */
const B1_LAST_SCRIPT = [0.3, 0.8, 0.1];

/** A1 holding `formula` beside B1:F1 = RAND()<0.5 and `values`, RAND answering B1_LAST_SCRIPT: A1, B1 and the draws. */
const rowMeasured = (formula: string, values: readonly number[]): unknown[] => {
  const cells = [`=${formula}`, "=RAND()<0.5", ...values].map((v) => ({ v }));
  const { answer: row, draws } = withScriptedDraws(B1_LAST_SCRIPT, () => new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [cells] }])[0]?.data[0]);
  return [...(row ?? []).slice(0, 2), draws];
};

/** `SUM(RAND(),SWITCH(RAND()<0.5,{TRUE,FALSE},A1,5))` as main answers it: the case table draws the decision twice. */
const MAIN_SWITCH_OVER_CASES = 6.3;

/** `SUM(RAND(),IF(RAND()<0.5,A1,A2))` drawn in turn, as main draws it: A2 after a first draw of 0.3. */
const MAIN_IN_TURN_SUM = 11.3;

/** IFs each deciding the next, and the registry lookups a linear scan makes per call (reading it, then shaping it). */
const NESTED_IFS = 12;
const VISITS_PER_CALL = 2;

/** Spaces written ahead of a call, more than a scan should look back over for each later call. */
const SPACES = 4000;

/** ABS calls around a choice that nest it past Excel's limit of brackets. */
const PAST_NESTING_LIMIT = 62;

/** `SUM(RAND(),IF(RAND()<0.5,A1,HANDED_DRAWS))` as main answers it, the branch drawing in turn. */
const MAIN_HANDED_BRANCH_SUM = 2.3;
const MAIN_HANDED_BRANCH_DRAWS = 4;
/** `SUM(RAND(),IF(RAND()<0.5,A1,LET(RAND,1,2)))` as main answers it. */
const MAIN_IN_TURN_SUM_SPELLED = 2.3;
/** The row a choice `IF(d,A11,A1)` answers when its decider is drawn once (TRUE). */
const SCRIPT_FIRST_TRUE_ROW = 11;
/** The sibling decision taking the first draw (E1), then B1 its own (FALSE, so D1). */
const SIBLING_FIRST_SUM = 13;
/** `XLOOKUP (` spelled with a space, as main draws it. */
const MAIN_SPACED_LOOKUP_DRAWS = 3;
/** XLOOKUP whose key draws twice through MAP, missing and so taking its drawing fallback, as main draws it. */
const MAIN_HANDED_LOOKUP_DRAWS = 3;

/** `formula` with every `RAND()<0.5` decided as written, drawing nothing. */
const undrawn = (formula: string): string => formula.replaceAll("RAND()<0.5", "TRUE");

/** A calculation drawing twice through a function handed to MAP by name. */
const HANDED_DRAWS = "SUM(MAP({1,1},{1,1},RANDBETWEEN))";

// `$` is the drawn decision, `t` its LET name; each choice may answer A11, which is blank.
const DECISIONS: readonly (readonly [string, string])[] = [
  ["ISBLANK(IF($,A11,A1))", "RAND()<2"],
  ["ISBLANK(IF($,A11,A1))", "RAND()>2"],
  ["ISBLANK(IF($,A11,A1))", "ROWS(RANDARRAY(3))"],
  ["ISBLANK(IF($,A11,A1))", "RAND()/0"],
  ["ISBLANK(IF($,A11,A1))", "RANDARRAY(2)<2"],
  ["ISBLANK(CHOOSE($,A1,A11))", "1+(RAND()<2)"],
  ["ISBLANK(CHOOSE($,A11,A1))", "3+RAND()"],
  ["ISBLANK(IFS($,A11,TRUE,A1))", "RAND()<2"],
  ["ISBLANK(SWITCH($,0,A11,A1))", "ROUND(RAND()*0,0)"],
  ['IF($,A11,A1)&"!"', "RAND()<2"],
  ['CONCAT(IF($,A11,A1),"x")', "RAND()<2"],
  ["ISREF(IF($,A11,A1))", "RAND()<2"],
  ["ROW(IF($,A11,A1))", "RAND()<2"],
  ['CELL("address",IF($,B1,A1))', "RAND()<2"],
  ["COUNTBLANK(IF($,A10:A12,A1))", "RAND()<2"],
  ["SUM(IF($,A1:A3,B1:B3))", "RAND()<2"],
  ["IF($,A1:A3,B1:B3)*2", "RAND()<2"],
  ["SUM(IF($,A1,B1)*{1,1})", "RAND()<0.5"],
  ["SUM(IF($,A1,B1)+A1:A3)", "RAND()>0.5"],
  ["RAND()+IF($,A1,B1)", "RAND()<0.5"],
  ["RAND()&IF($,A11,A1)", "RAND()>0.5"],
  ["LET(x,IF($,A11,(A1,B1)),ISBLANK(x))", "RAND()<0.5"],
  ["SUM(RAND(),COUNTIF(IF($,A1:A3,B1:B3),1))", "RAND()<0.5"],
  ["SUM(RAND(),VLOOKUP(1,IF($,A1:B3,A1:C3),2))", "RAND()<0.5"],
  ["SUM(RAND(),ROW(IF($,A11,A1)))", "RAND()<0.5"],
  ["RAND()&ISREF(IF($,A11,5))", "RAND()<0.5"],
  ['RAND()&CELL("address",IF($,B1,A1))', "RAND()<0.5"],
  ["SUM(RAND(),COUNTBLANK(IF($,A10:A12,A1)))", "RAND()<0.5"],
  ["SUM(RAND(),SUM(IF($,A1:A3,B1:B3)))", "RAND()<0.5"],
  ['SUM(RAND(),SWITCH($,"a""b",5,A1))', "RAND()<0.5"],
  ["LET(x,IF($,Sheet2!A1:Sheet2!A2,5),ISREF(x))", "RAND()<2"],
  ["SUM(RAND(),IF($,Sheet2!A1:Sheet2!A2,5))", "RAND()<0.5"],
  ["ISBLANK(IF($,A11,A1))+SUM(Sheet2!A1:Sheet2!A2)", "RAND()<2"],
  ["SUM(RAND(),IF($,Sheet2!A1 :Sheet2!A2,5))", "RAND()<0.5"],
  ["ISBLANK(IF($,A11,A1))+SUM(Sheet2!A1 : Sheet2!A2)", "RAND()<2"],
  ["IFERROR(IF ($,A1,A2),RAND())", "RAND()<0.5"],
  ['IF ($,A11,A1)&"!"', "RAND()<0.5"],
  ["ISBLANK(IF($,A11,A1))+ISERROR(#CALC!)+ISERROR(#SPILL!)+ISERROR(#ERROR!)", "RAND()<2"],
  ['ISBLANK(IF($,A11,A1))+LEN("\\")+LEN("XX!A1")+LEN("INDIRECT[")', "RAND()<2"],
  ["LET(x,IF($,A11,(A1,B1)),ISBLANK(x))", "RAND()>0.5"],
  ["ISBLANK(IFERROR(IF($,A11,A1),A2))", "RAND()<0.5"],
  ["ISREF(IFNA(IF($,A11,A1),A2))", "RAND()>0.5"],
];

/** `call` with `draw` at `$` as LET binds it, after a `RAND()` written before it, so each is drawn in the order written. */
function boundInOrder(call: string, draw: string): string {
  const [before = "", after = ""] = call.split("$");
  return before.includes("RAND()") ? `LET(r,RAND(),t,${draw},${before.replace("RAND()", "r")}t${after})` : `LET(t,${draw},${call.replace("$", "t")})`;
}

/** A choice decided by an array, its decider, and the choice reading the decider bound as `u`. */
const ARRAY_DECIDED = [
  ["IF(IF(RAND()<0.5,{TRUE,TRUE},{FALSE,FALSE}),A1,A2)", "IF(RAND()<0.5,{TRUE,TRUE},{FALSE,FALSE})", "IF(u,A1,A2)"],
  ["CHOOSE(IF(RAND()<0.5,{1,1},{2,2}),A1,A2)", "IF(RAND()<0.5,{1,1},{2,2})", "CHOOSE(u,A1,A2)"],
  ["IF(RAND()<0.5+{0,0},A1,A2)", "RAND()<0.5+{0,0}", "IF(u,A1,A2)"],
];

describe("a choosing call decided by a draw", () => {
  it("answers and draws as its draws bound by LET in the order written", () => {
    DECISIONS.forEach(([call, draw]) => {
      const formula = call.replace("$", draw);
      assert.deepEqual(measured(formula), measured(boundInOrder(call, draw)), formula);
    });
  });

  it("answers the blank cell it chooses after one draw", () => {
    assert.deepEqual(measured("ISBLANK(IF(ROWS(RANDARRAY(3)),A11,A1))"), [true, 1]);
    assert.deepEqual(measured('IF(RAND()<2,A11,A1)&"!"'), ["!", 1]);
  });

  it("holds the decisions of a formula once each, in the order written, through the calls reading them", () => {
    [
      ["ISBLANK(IF(t,A11,A1))+ISBLANK(IF(u,A1,A11))", "ISBLANK(IF(RAND()<0.5,A11,A1))+ISBLANK(IF(RAND()<0.5,A1,A11))"],
      ["ISBLANK(IF(t,A11,A1))+IF(u,A1,B1)", "ISBLANK(IF(RAND()<0.5,A11,A1))+IF(RAND()<0.5,A1,B1)"],
      ["SUM(--ISBLANK(IF(t,A11,A1)),IF(u,A1,B1))", "SUM(--ISBLANK(IF(RAND()<0.5,A11,A1)),IF(RAND()<0.5,A1,B1))"],
      ["SUM(IF(t,A1,B1),IF(u,(A1,B1),A2))", "SUM(IF(RAND()<0.5,A1,B1),IF(RAND()<0.5,(A1,B1),A2))"],
      ["IF(ISBLANK(IF(t,A11,A1)),100,0)+IF(u,A1,A2)", "IF(ISBLANK(IF(RAND()<0.5,A11,A1)),100,0)+IF(RAND()<0.5,A1,A2)"],
    ].forEach(([bound = "", formula = ""]) => assert.deepEqual(measured(formula), measured(`LET(t,RAND()<0.5,u,RAND()<0.5,${bound})`), formula));
  });

  it("answers a decision beside calls, in brackets too, as LET binding its draws in the order written", () => {
    [
      ["LET(r,RAND(),t,RAND()<0.5,SUM(r,IF(t,A1,A2)))", "SUM(RAND(),IF(RAND()<0.5,A1,A2))"],
      ["LET(t,RAND()<0.5,SUM((IF(t,A1,B1)+1)*{1,1}))", "SUM((IF(RAND()<0.5,A1,B1)+1)*{1,1})"],
      ['LET(t,RAND()<0.5,(IF(t,A11,A1)&"!"))', '(IF(RAND()<0.5,A11,A1)&"!")'],
    ].forEach(([bound = "", formula = ""]) => assert.deepEqual(measured(formula), measured(bound), formula));
  });

  it("is bound by LET as the reference it chooses", () => {
    assert.deepEqual(measured("LET(t,IF(RAND()<2,A11,A1),ISBLANK(t))"), [true, 1]);
    assert.deepEqual(measured("LET(t,IF(RAND()<2,A1:A3,B1:B3),ISREF(t))"), [true, 1]);
  });

  it("is bound by LET as the reference it chooses through the call it is bound in", () => {
    [
      ["IFERROR(IF($,A11,A1),5)", "ISBLANK(x)"],
      ["IFNA(IF($,A11,A1),5)", "ISBLANK(x)"],
      ["TAKE(IF($,A11:A12,B1:B2),1)", "ISREF(x)"],
      ["OFFSET(IF($,A11,A1),0,0)", "ISBLANK(x)"],
      ["XLOOKUP(1,A1:A3,IF($,B1:B3,C1:C3))", 'CELL("address",x)'],
    ].forEach(([bound = "", reading = ""]) =>
      assert.deepEqual(
        measured(`LET(x,${bound.replace("$", "RAND()<0.5")},${reading})`),
        measured(`LET(t,RAND()<0.5,LET(x,${bound.replace("$", "t")},${reading}))`),
        bound,
      ),
    );
  });

  it("is bound by LET decided in its turn where it chooses a function, called with what it chooses", () => {
    assert.deepEqual(measured("LET(fn,IF(RAND()<0.5,ABS,A1),fn(-2))"), [2, 1]);
    assert.deepEqual(measured("LET(fn,CHOOSE(1+(RAND()<0.5),A1,ABS),fn(-2))"), [2, 1]);
    // A bare choice whose decider only draws and whose answers are written as they answer is decided in its turn (#755).
    assert.deepEqual(measured("LET(fn,IF(RAND()<0.5,ABS,A1),5)"), [5, 1]);
  });

  it("draws anew in each LAMBDA call", () => {
    assert.deepEqual(measured("SUM(--MAP({1,2},LAMBDA(x,ISBLANK(IF(RAND()<0.5,A11,A1)))))"), [1, 2]);
  });
});

describe("a drawn reference choice a catcher answers", () => {
  it("is bound by LET as the reference a catcher answers, drawn once (#771)", () => {
    assert.deepEqual(measured("LET(x,IFERROR(IF(RAND()<0.5,A11,A1),5),ISBLANK(x))"), [true, 1]);
    assert.deepEqual(measured("LET(x,IFNA(IF(RAND()<0.5,A11,A1),5),ISBLANK(x))"), [true, 1]);
    assert.deepEqual(measured("LET(x,IFERROR(IF(RAND()<0.5,A1,A11),5),ISREF(x))"), [true, 1]);
    assert.deepEqual(measured("LET(x,IFERROR(IF(RAND()<0.5,A1,A11),5),ISBLANK(x))"), [false, 1]);
    assert.deepEqual(measured("LET(x,IFERROR(IF(RAND()<0.5,1/0,A1),5),ISREF(x))"), [false, 1]);
    assert.deepEqual(measured('LET(x,IFNA(IF(RAND()<0.5,NA(),A1),"n"),x)'), ["n", 1]);
  });
});

describe("a choosing call deciding another", () => {
  it("holds the decision deciding a choice that decides another, as bound by LET", () => {
    ["ROW", "ISREF", 'CELL("address",'].forEach((reader) => {
      const read = (decision: string): string => `${reader.endsWith(",") ? reader : `${reader}(`}IF(IF(${decision},A11:A11,A1),A11,A1))`;
      assert.deepEqual(measured(read("RAND()<0.5")), measured(`LET(u,RAND()<0.5,${read("u")})`), reader);
    });
    const bound = (decision: string): string => `LET(x,IF(IF(${decision},A11:A11,A1),A11,A1),ISREF(x))`;
    assert.deepEqual(measured(bound("RAND()<0.5")), measured(`LET(u,RAND()<0.5,${bound("u")})`));
  });

  it("draws a competing decision after the draw inside a deciding catcher or choice, not after its answer", () => {
    const sibling = "IF(RAND()<0.5,E1,F1)";
    const deciders: readonly (readonly [string, readonly number[]])[] = [
      ["IFERROR(IF($,B1,C1),0)", [1, 11, 2, 22]],
      ["IFNA(IF($,B1,C1),0)", [1, 11, 2, 22]],
      ["IF(IF($,B1,C1),C1,D1)", [1, 0, 2, 22]],
    ];
    deciders.forEach(([decider, values]) => {
      const formula = `SUM(IF(${decider.replace("$", "RAND()<0.5")},C1,D1),${sibling})`;
      const bound = `LET(u,RAND()<0.5,v,RAND()<0.5,SUM(IF(${decider.replace("$", "u")},C1,D1),${sibling.replace("RAND()<0.5", "v")}))`;
      assert.deepEqual(rowMeasured(formula, values), rowMeasured(bound, values), decider);
    });
  });

  it("evaluates a decider whole where a choice in it answers a function, as LET binding that decider's value", () => {
    const sibling = "IF(RAND()<0.5,E1,F1)";
    ["IF(RAND()<0.5,B1,ABS)", "CHOOSE(1+(RAND()<0.5),B1,B1,ABS)"].forEach((decider) => {
      const formula = `SUM(RAND(),IF(${decider},C1,D1),${sibling})`;
      // `+0` binds the value: LET binds a choice among functions as written, a function to call.
      const bound = `LET(r,RAND(),t,${decider}+0,v,RAND()<0.5,SUM(r,IF(t,C1,D1),${sibling.replace("RAND()<0.5", "v")}))`;
      assert.deepEqual(rowMeasured(formula, [1, 11, 2, 22]), rowMeasured(bound, [1, 11, 2, 22]), decider);
    });
  });

  it("holds the draw inside a catcher deciding a choice, not the catcher's answer", () => {
    ["IFERROR", "IFNA"].forEach((catcher) => {
      const read = (first: string, decision: string): string => `SUM(${first},ROW(IF(${catcher}(IF(${decision},A11:A11,A1),0),A11,A1)))`;
      assert.deepEqual(measured(read("RAND()", "RAND()<0.5")), measured(`LET(r,RAND(),u,RAND()<0.5,${read("r", "u")})`), catcher);
    });
  });
});

describe("which choices decided by a draw are held", () => {
  it("draws a choice that answers only values in its turn, as before", () => {
    [
      "IFS($,5,A1,6)",
      "SWITCH($,A1,5,6)",
      "IF($,INDEX(A1:A3,1)+1,5)",
      "IF($,INDEX({1,2},1),5)",
      "IF($,TAKE({1;2},1),5)",
      "IF($,DROP({1,2},,1),5)",
      "IF($,XLOOKUP(1,{1},{2}),5)",
      "IF($,INDEX(A1:A3,1),5)",
      "IF($,OFFSET(A1,1,0),5)",
      "IF($,TAKE(A1:A3,1),5)",
      'IF($,INDIRECT("A2"),5)',
      "IF($,XLOOKUP(1,A1:A3,B1:B3),5)",
      "IF($,IFERROR(A11,5),5)",
      "IF($,IFNA(A1,5),5)",
    ].forEach((choice) =>
      assert.deepEqual(
        measured(`SUM(RAND(),${choice.replace("$", "RAND()<0.5")})`),
        measured(`SUM(RAND(),LET(t,RAND()<0.5,${choice.replace("$", "t")}))`),
        choice,
      ),
    );
  });

  it("draws in turn where a value written in a case or a later condition takes the choice element by element", () => {
    assert.deepEqual(measured("SUM(RAND(),SWITCH(RAND()<0.5,{TRUE,FALSE},A1,5))"), [MAIN_SWITCH_OVER_CASES, 3]);
    assert.deepEqual(measured("SUM(RAND(),IFS(RAND()<0.5,A1,{TRUE,FALSE},5))"), ["#N/A", 3]);
  });

  it("draws in turn where an answer only looks like a cell, past the grid, as a LET may bind such a name", () => {
    ["XFE1", "A1048577", "FOOBAR1"].forEach((name) =>
      assert.deepEqual(
        measured(`IFERROR(SUM(RAND(),IF(RAND()<0.5,${name},5),LET(${name},1,0)),RAND())`),
        measured(`IFERROR(SUM(RAND(),LET(t,RAND()<0.5,IF(t,${name},5)),LET(${name},1,0)),RAND())`),
        name,
      ),
    );
  });
});

describe("a choice reading a function by name", () => {
  it("draws a decider handing a function by name once, as LET binds it", () => {
    assert.deepEqual(measured(`ISBLANK(IF(${HANDED_DRAWS},A11,A1))`), measured(`LET(t,${HANDED_DRAWS},ISBLANK(IF(t,A11,A1)))`));
  });

  it("leaves a pick deciding a choice to be read in turn, as LET binds the reference it picks", () => {
    ["XLOOKUP(1,C1,B1,RAND())", "XLOOKUP(9,C1,B1,RAND())"].forEach((pick) => {
      const formula = `SUM(IF(${pick},C1,D1),IF(RAND()<0.5,E1,F1))`;
      const bound = `LET(t,${pick},u,RAND()<0.5,SUM(IF(t,C1,D1),IF(u,E1,F1)))`;
      assert.deepEqual(rowMeasured(formula, [1, 11, 2, 22]), rowMeasured(bound, [1, 11, 2, 22]), pick);
    });
    assert.deepEqual(rowMeasured("SUM(IF(XLOOKUP(1,C1,B1,RAND()),C1,D1),IF(RAND()<0.5,E1,F1))", [1, 11, 2, 22]), [SIBLING_FIRST_SUM, false, 2]);
  });

  it("holds a choice decided by an array by its written form, as an outer LET binds it", () => {
    ARRAY_DECIDED.forEach(([choice = "", decider = "", bound = ""]) =>
      assert.deepEqual(measured(`SUM(${choice},RAND())`), measured(`LET(u,${decider},r,RAND(),SUM(${bound},r))`), choice),
    );
  });

  it("answers and draws as LET binding its draws in the order written where a direct draw comes before it", () => {
    ARRAY_DECIDED.forEach(([choice = "", decider = "", bound = ""]) =>
      assert.deepEqual(measured(`SUM(RAND(),${choice})`), measured(`LET(r,RAND(),u,${decider},SUM(r,${bound}))`), choice),
    );
  });
});

describe("a decider LET binds differently", () => {
  it("draws a decider holding a union it cannot answer once, bound by LET or not (#664)", () => {
    ["LET(v,RAND()<0.5,SUM((A1,B1))*v)", "IF(RAND()<0.5,SUM((A1,B1)),0)"].forEach((decider) => {
      assert.deepEqual(measured(`ROW(IF(${decider},A11,A1))`), [SCRIPT_FIRST_TRUE_ROW, 1], decider);
      assert.deepEqual(measured(`LET(t,${decider},ROW(IF(t,A11,A1)))`), [SCRIPT_FIRST_TRUE_ROW, 1], decider);
    });
  });

  it("binds through LET the reference of a choice whose decider still draws once a decision inside it is held", () => {
    ["ROW", "ISREF"].forEach((reader) => {
      const bound = (decision: string): string => `LET(x,IF(SUM(IF(${decision},A1,A2),RAND()),A11,A1),${reader}(x))`;
      assert.deepEqual(measured(bound("RAND()<0.5")), measured(`LET(u,RAND()<0.5,${bound("u")})`), reader);
    });
    assert.deepEqual(measured("LET(x,IF(SUM(IF(RAND()<0.5,A1,A2),RAND()),A11,A1),ROW(x))"), [SCRIPT_FIRST_TRUE_ROW, 2]);
    assert.deepEqual(measured("LET(x,IF(SUM(IF(RAND()<0.5,A1,A2),RAND()),A11,A1),ISREF(x))"), [true, 2]);
  });

  it("reads a decision as main does where a name spelled as a drawing function is bound by LET, refusing by spelling", () => {
    assert.deepEqual(measured("SUM(RAND(),IF(RAND()<0.5,A1,LET(RAND,1,2)))"), [MAIN_IN_TURN_SUM_SPELLED, 2]);
  });

  it("keeps main's reading of a lookup that draws nothing, and of a lookup spelled with a space before its bracket", () => {
    assert.deepEqual(measured("LET(x,IF(TRUE,A11,MAP({1},{1},RANDBETWEEN)),ISBLANK(x))"), [true, 0]);
    assert.deepEqual(measured("ISREF(XLOOKUP(99,A1:A3,B1:B3,IF(TRUE,A11,LET(RAND,1,RAND))))"), [true, 0]);
    assert.deepEqual(measured("ISREF(XLOOKUP (1,A1:A3,B1:B3,RAND()))"), [false, MAIN_SPACED_LOOKUP_DRAWS]);
    assert.deepEqual(measured("ROW(XLOOKUP (1,A1:A3,B1:B3,RAND()))"), ["#NAME?", MAIN_SPACED_LOOKUP_DRAWS]);
  });

  it("draws in turn where a branch draws through a function handed by name, and picks once before a drawing fallback", () => {
    assert.deepEqual(measured(`SUM(RAND(),IF(RAND()<0.5,A1,${HANDED_DRAWS}))`), [MAIN_HANDED_BRANCH_SUM, MAIN_HANDED_BRANCH_DRAWS]);
    assert.deepEqual(measured(`ISREF(XLOOKUP(${HANDED_DRAWS},A1:A3,B1:B3,RAND()))`), [false, MAIN_HANDED_LOOKUP_DRAWS]);
  });

  it("draws nothing for a choice in a fallback its call leaves unread", () => {
    assert.deepEqual(measured("XLOOKUP(1,A1:A3,B1:B3,IF(RAND()<0.5,A1,A2))"), [2, 0]);
    assert.deepEqual(measured("FILTER(A1,TRUE,IF(RAND()<0.5,A1,A2))"), [1, 0]);
  });

  it("draws nothing where a call fails before reading the choice, or the choice takes no such count", () => {
    [
      "SUM(XX!A1,IF(RAND()<0.5,A1,A2))",
      "EDATE(TRUE,IF(RAND()<0.5,A1,A2))",
      "ISREF(IF(RAND()<0.5,A1,A2),1)",
      "ISREF(IF(RAND()<0.5,A1,B1,5))",
      "SUM(IF(RAND()<0.5,A1,B1,5))",
      "1+IF(RAND()<0.5,A1,B1,5)",
      "LET(x,IF(RAND()<0.5,A1,B1,5),x)",
    ].forEach((formula) => assert.deepEqual(measured(formula), [answer(`=${undrawn(formula)}`), 0], formula));
    assert.deepEqual(measured("ISREF(IFERROR(RAND(),A1,5))"), [answer("=ISREF(IFERROR(1,A1,5))"), 0]);
  });
});

describe("a formula that may name a missing sheet", () => {
  it("reads a lookup's reference as main does in a cell naming a missing sheet", () => {
    assert.deepEqual(measured("ISREF(XLOOKUP(1,A1:A3,B1:B3,XX!A1+RAND()))"), [false, 0]);
    assert.deepEqual(measured("IF(TRUE,ISREF(XLOOKUP(1,A1:A3,B1:B3,RAND())),XX!A1)"), [false, 0]);
    assert.deepEqual(measured("LET(x,XLOOKUP(1,A1:A3,B1:B3,RAND()),ISREF(x))+ISERROR(#REF!)"), [1, 0]);
  });

  it("vetoes only its own cell: a cell it reads on the way holds its decisions as before", () => {
    const row = (first: string) => [[{ v: first }, { v: "=ISBLANK(IF(RAND()<2,C1,D1))" }, { v: "" }, { v: 4 }]];
    ["=IF(TRUE,B1,#REF!)", "=B1"].forEach((first) =>
      assert.deepEqual(new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: row(first) }])[0]?.data[0]?.slice(0, 2), [true, true], first),
    );
  });

  it("keeps main's answer, drawing nothing, where nothing draws", () => {
    assert.deepEqual(measured("ROW(LAMBDA(x,Sheet2!A1:x)(Sheet2!A2))+IF(TRUE,0,#REF!)"), measured("ROW(LAMBDA(x,Sheet2!A1:x)(Sheet2!A2))+IF(TRUE,0,1)"));
  });

  it("reads a missing sheet's cell IFERROR catches as a cell holding its #REF!, the formula then failing where that cell fails it (#870)", () => {
    assert.deepEqual(measured("IFERROR(SUM(IF(RAND()<0.5,A1,IF(TRUE,XX!A1,0))),RAND())"), [1, 1]);
    [
      "IFERROR(SUM(INDEX(XX!A1,1),IF(RAND()<0.5,A1,A2)),RAND())",
      'IFERROR(SUM(LEN("a""b"),INDEX(XX!A1,1),IF(RAND()<0.5,A1,A2)),RAND())',
      "IFERROR(SUM(INDEX(@XX!A1:A2,1),IF(RAND()<0.5,A1,A2)),RAND())",
    ].forEach((formula) => assert.deepEqual(measured(formula), [SCRIPT[1], 2], formula));
  });

  it("draws as before in a formula naming a sheet the workbook lacks, which may fail first", () => {
    [
      "IFERROR(SUM(INDEX(XX:Sheet2!A1,1),IF(RAND()<0.5,A1,A2)),RAND())",
      "IFERROR(SUM(INDEX('XX:Sheet2'!A1,1),IF(RAND()<0.5,A1,A2)),RAND())",
      'IFERROR(SUM(INDIRECT("XX!A1"),IF(RAND()<0.5,A1,A2)),RAND())',
      'IFERROR(SUM(INDIRECT("X"&"X!A1"),IF(RAND()<0.5,A1,A2)),RAND())',
      'IFERROR(SUM(INDEX(MAP("XX!A1",INDIRECT),1),IF(RAND()<0.5,A1,A2)),RAND())',
      "IFERROR(税IF(RAND()<0.5,A1,A2),RAND())",
      "IFERROR(ıF(RAND()<0.5,A1,A2),RAND())",
    ].forEach((formula) => assert.deepEqual(measured(formula), [SCRIPT[0], 1], formula));
    [
      "IF(TRUE,SUM(RAND(),IF(RAND()<0.5,A1,A2)),XX!A1)",
      "LET(x,IF(TRUE,SUM(RAND(),IF(RAND()<0.5,A1,A2)),XX!A1),x)",
      "LET(x,XX!A1,fn,IF,SUM(RAND(),fn(RAND()<0.5,A1,A2)))",
      "SUM(RAND(),IF(RAND()<0.5,A1,A2),ISOMITTED(XX!A1))",
      "SUM(RAND(),IF(RAND()<0.5,A1,A2),LAMBDA(x,0)(XX!A1))",
      "IF(TRUE,SUM(RAND(),IF(RAND()<0.5,A1,A2)),@XX!A1:A2)",
      "IF(TRUE,SUM(RAND(),IF(RAND()<0.5,A1,A2)),XX!A1 XX!B1)",
      "IF(TRUE,SUM(RAND(),IF(RAND()<0.5,A1,A2)),XX!XFE1)",
      "IF(TRUE,SUM(RAND(),IF(RAND()<0.5,A1,A2)),XX!A1:Sheet2!A2)",
    ].forEach((formula) => assert.deepEqual(measured(formula), [MAIN_IN_TURN_SUM, 2], formula));
  });

  it("leaves ISBLANK of a drawn choice to its own commitment where no decision is held, as LET binding the decider", () => {
    const deep = (body: string): string => `${"ABS(".repeat(PAST_NESTING_LIMIT)}${body}${")".repeat(PAST_NESTING_LIMIT)}`;
    [
      ["ISBLANK(IF(RAND()<2,A11,A1))+ISERROR(#REF!)", "LET(d,RAND()<2,ISBLANK(IF(d,A11,A1)))+ISERROR(#REF!)", 2],
      ['ISBLANK(IF(RAND()<2,A11,A1))+ISREF(INDIRECT("A1"))', 'LET(d,RAND()<2,ISBLANK(IF(d,A11,A1)))+ISREF(INDIRECT("A1"))', 2],
      [deep("ISBLANK(IF(RAND()<0.5,A11,A1))"), deep("LET(d,RAND()<0.5,ISBLANK(IF(d,A11,A1)))"), 1],
    ].forEach(([inline, bound, expected]) => {
      assert.deepEqual(measured(String(inline)), [expected, 1], String(inline));
      assert.deepEqual(measured(String(inline)), measured(String(bound)), String(inline));
    });
  });
});

describe("where a choice decided by a draw draws as before, or as bound by LET", () => {
  it("draws a choice selecting an array of values in its turn, its second draw deciding", () => {
    ["INDEX(A1:A3,{1;2})", "XLOOKUP({1;11},A1:A3,B1:B3)", "IF({TRUE,FALSE},A1,2)"].forEach((selector) =>
      assert.deepEqual(measured(`SUM(RAND(),IF(RAND()<0.5,${selector},5))`), [SCRIPT[0] + 5, 2], selector),
    );
  });

  it("draws a choice its own handler refuses as before", () => {
    assert.deepEqual(measured("IFERROR(IFS(RAND()<0.5,A1,TRUE),RAND())"), [SCRIPT[0], 1]);
  });

  it("draws as bound by LET where the reader refuses an argument it was handed", () => {
    ['CELL("bad",$)', "SUBTOTAL(99,$)", "AGGREGATE(99,0,$)", "COUNTIFS(A1,1,$)", "SUMIFS(A1,A1,1,$)"].forEach((reader) =>
      assert.deepEqual(
        measured(`IFERROR(${reader.replace("$", "IF(RAND()<0.5,A1,A2)")},RAND())`),
        measured(`LET(t,RAND()<0.5,IFERROR(${reader.replace("$", "IF(t,A1,A2)")},RAND()))`),
        reader,
      ),
    );
  });

  it("draws nothing for a choice in an untaken branch of a choice it decides", () => {
    assert.deepEqual(measured("IF(FALSE,ISBLANK(IF(RAND()<0.5,A11,A1)),0)+IF(RAND()<0.5,A1,A2)"), [1, 1]);
  });

  it("leaves a catcher whose first argument may be a reference it cannot hold", () => {
    assert.deepEqual(measured("ISBLANK(IFERROR(IF(TRUE,A11,RAND()),1))"), [true, 0]);
    assert.deepEqual(measured("ISBLANK(IFERROR(IF(TRUE,LET(x,A11,y,x,y),RAND()),A1))"), [true, 0]);
    assert.deepEqual(measured("ISBLANK(IFNA(IF(TRUE,LET(x,A11,y,x,y),RAND()),A1))"), [true, 0]);
  });

  it("draws nothing for a choice in a branch not taken", () => {
    assert.deepEqual(measured("IF(FALSE,ISBLANK(IF(RAND()<2,A11,A1)),5)"), [5, 0]);
  });
});

describe("XLOOKUP with a drawing if_not_found", () => {
  it("answers the reference it finds without drawing", () => {
    assert.deepEqual(measured("ISREF(XLOOKUP(1,A1:A3,B1:B3,RAND()))"), [true, 0]);
    assert.deepEqual(measured("ROW(XLOOKUP(1,A1:A3,B1:B3,RAND()))"), [1, 0]);
  });

  it("draws the fallback once when it answers it", () => {
    assert.deepEqual(measured("ISREF(XLOOKUP(99,A1:A3,B1:B3,RAND()))"), [false, 1]);
    assert.deepEqual(measured("XLOOKUP(99,A1:A3,B1:B3,RAND())"), measured("LET(t,RAND(),XLOOKUP(99,A1:A3,B1:B3,t))"));
  });
});

const FOUND: readonly (readonly [string, string, string])[] = [
  ["IF(RAND()<2,A11,A1)", "RAND()<2", "IF(X,A11,A1)"],
  ["(CHOOSE(NOW(),A1,B1))", "NOW()", "(CHOOSE(X,A1,B1))"],
  ["IF(MYFN(),A1:A3,1)", "MYFN()", "IF(X,A1:A3,1)"],
  ["IF(RAND()<2,(Sheet2!A1),1)", "RAND()<2", "IF(X,(Sheet2!A1),1)"],
  ["SWITCH(RAND(),1,2,A1)", "RAND()", "SWITCH(X,1,2,A1)"],
  ["IFS(RAND()<2,A1)", "RAND()<2", "IFS(X,A1)"],
  ["IFS(RAND()<2,A1,B1,5)", "RAND()<2", "IFS(X,A1,B1,5)"],
  ["IF(RAND()<2,XX!A1,A1)", "RAND()<2", "IF(X,XX!A1,A1)"],
  ['SWITCH(RAND(),"a\\"b",1,A1)', "RAND()", 'SWITCH(X,"a\\"b",1,A1)'],
  ["SWITCH(RAND(),日本!A1,1,A1)", "RAND()", "SWITCH(X,日本!A1,1,A1)"],
  ["IF(RAND()<2,XFD1048576,1)", "RAND()<2", "IF(X,XFD1048576,1)"],
  ["IF(RAND()<2,INDEX(A1:A3,2),1)", "RAND()<2", "IF(X,INDEX(A1:A3,2),1)"],
];

const REFUSED: readonly string[] = [
  "",
  "RAND()",
  "IF(TRUE,A11,A1)",
  "IF(RAND()<2,1,2)",
  "LET(t,RAND(),A1)",
  "IF(RAND())",
  "SUM(RAND(),A1)",
  "IF(RAND()<2,A1)+1",
  'IF("RAND()",A1)',
  "IF(RAND()<2,IF(RAND()<2,5,6),6)",
  "IF(RAND()<2,IF(A1,5,6),6)",
  "IF(RAND()<2,SEQUENCE(3),1)",
  "IF(RAND()<2,INDEX(A1:A3,RANDBETWEEN(1,3)),A1)",
  "IFS(RAND()>2,A1,RAND()<2,A11)",
  "IFS(RAND()<2,5,A1,6)",
  "SWITCH(RAND()<2,A1,5,6)",
  "IF(RAND()<2,INDEX(A1:A3,1)+1,5)",
  "IF(RAND()<2,INDEX({1,2},1),5)",
  "IF(RAND()<2,TAKE(SEQUENCE(3),1),5)",
  "IF(RAND()<2,XLOOKUP(1,A1:A3,{1;2;3}),5)",
  "IF(RAND()<2,LET(x,A1,5),6)",
  "IF(RAND()<2,LET(x,1,A1),2)",
  "IF(RAND()<2,A1,B1,5)",
  "IF(RAND()<2,ABS,A1)",
  "IFERROR(1/RAND(),A11)",
  "IFERROR(IF(TRUE,B1,RAND()),1)",
  "IFNA(INDEX(A1:A3,RANDBETWEEN(1,3)),A1)",
  "IF(RAND()<2,INDEX(A1:A3,{1;2}),5)",
  "IF(RAND()<2,XLOOKUP({1;11},A1:A3,B1:B3),5)",
  "IF(RAND()<2,IF({TRUE,FALSE},A1,2),5)",
  "IF(RAND()<2,IFERROR({1,2},A1),5)",
  "IFS(RAND()<2,A1,TRUE)",
  "IF(RAND()<2,IF(TRUE,1,IF(1,A1)),2)",
  "IF(RAND()<2,IFERROR(A11,5),5)",
  "IF(RAND()<2,XLOOKUP(1,A1:A3,B1:B3),5)",
  'IF(RAND()<2,INDIRECT("A1"),5)',
  "IFERROR(IF(RAND()<2,A11,A1),A2)",
  "IFERROR(RAND(),A1)",
  "IF(IF(RAND()<2,A11,A1),A11,A1)",
  "SWITCH(RAND()<2,{TRUE,FALSE},A1,5)",
  "IFS(RAND()<2,A1,{TRUE,FALSE},5)",
  "IFS(RAND()<2,A1,B1>0,5)",
  "IF(RAND()<2,XFE1,5)",
  "IF(RAND()<2,A1048577,5)",
  "IF (RAND()<2,A1,5)",
];

describe("drawnDecision", () => {
  const reader = {
    isBuiltIn: (name: string): boolean => name !== "MYFN",
    mentionsMissingSheet: (text: string): boolean => text.includes("XX!"),
    takesArguments: (name: string, count: number): boolean => name !== "IF" || count <= 3,
    namesFunction: (text: string): boolean => text === "ABS",
    readsWhenNeeded: (): boolean => false,
    refusesBeforeReading: (): boolean => false,
    handsAnew: (): boolean => false,
    choosesCallables: (): boolean => false,
  };

  it("finds a choosing call whose first argument may answer anew and one of whose answers is a reference", () => {
    FOUND.forEach(([text = "", decider, written]) => {
      const decision = drawnDecision(text, reader);
      assert.ok(decision, text);
      assert.equal(decision.decider, decider, text);
      assert.equal(decision.decidedBy("X"), written, text);
    });
  });

  it("finds nothing else", () => {
    REFUSED.forEach((text) => assert.equal(drawnDecision(text, reader), null, text));
  });
});

describe("decisionSpans and withDecisionsHeld", () => {
  const reader = {
    isBuiltIn: (): boolean => true,
    mentionsMissingSheet: (text: string): boolean => text.includes("XX!"),
    takesArguments: (name: string, count: number): boolean => name !== "EDATE" || count === 2,
    namesFunction: (): boolean => false,
    readsWhenNeeded: (name: string): boolean => ["IF", "IFS", "IFERROR", "LET"].includes(name),
    refusesBeforeReading: (name: string): boolean => name === "EDATE",
    handsAnew: (text: string): boolean => text.includes("RANDBETWEEN"),
    choosesCallables: (): boolean => false,
  };
  const held = (formula: string): string => {
    const holding = { evaluate: (text: string): string => text, hold: (value: unknown): string => `H(${String(value)})`, reference: (): null => null };
    return withDecisionsHeld(formula, decisionSpans(formula, reader), reader, holding);
  };

  it("finds the innermost of nested decisions visiting each call a bounded number of times", () => {
    const visits = { count: 0 };
    const counting = { ...reader, takesArguments: (name: string, count: number): boolean => (visits.count += 1) > 0 && reader.takesArguments(name, count) };
    const nested = `${"IF(".repeat(NESTED_IFS)}RAND()<0.5${",A1,A2)".repeat(NESTED_IFS)}`;
    const innermost = nested.indexOf("IF(RAND()");
    assert.deepEqual(decisionSpans(nested, counting), [{ start: innermost, end: innermost + "IF(RAND()<0.5,A1,A2)".length }]);
    assert.ok(visits.count <= NESTED_IFS * VISITS_PER_CALL, String(visits.count));
  });

  it("holds each decision the formula reads before answering, in the order written", () => {
    [
      ["IF(RAND()<2,A11,A1)", "IF(H(RAND()<2),A11,A1)"],
      ["IFERROR(IF(RAND()<2,A11,A1),A2)", "IFERROR(IF(H(RAND()<2),A11,A1),A2)"],
      ["SUM(ISBLANK(IF(RAND()<2,A11,A1)),(IF(NOW(),A1,A2)+1))", "SUM(ISBLANK(IF(H(RAND()<2),A11,A1)),(IF(H(NOW()),A1,A2)+1))"],
      ["IF(ISBLANK(IF(RAND()<2,A11,A1)),IF(RAND()<2,A1,A2),0)", "IF(ISBLANK(IF(H(RAND()<2),A11,A1)),IF(RAND()<2,A1,A2),0)"],
      ["IF(IF(RAND()<2,A11:A11,A1),A11,A1)", "IF(IF(H(RAND()<2),A11:A11,A1),A11,A1)"],
      ["SUM(( IF( RAND()<2 , A11,A1) ))", "SUM(( IF( H(RAND()<2) , A11,A1) ))"],
    ].forEach(([formula = "", written]) => assert.equal(held(formula), written, formula));
  });

  it("holds nothing in an argument read only when needed, or in a call failing before it reads", () => {
    [
      "IF(FALSE,IF(RAND()<2,A1,A2),0)",
      "LET(x,IF(RAND()<2,A1,A2),x)",
      "IFERROR(IFS(IF(RAND()<2,A1,A2),1,TRUE),0)",
      "SUM(XX!A1,IF(RAND()<2,A1,A2))",
      "IF(RAND()<2,XX!A1,A1)",
      "SUM(IF(RAND()<2,A1,IF(TRUE,XX!A1,0)))",
      "SUM(INDEX(XX!A1,1),IF(RAND()<2,A1,A2))",
      "EDATE(1,IF(RAND()<2,A1,A2))",
      "IF(RAND()<2,A1,MAP(1,RANDBETWEEN))",
      "EDATE(IF(RAND()<2,A1,A2))",
      "A1:IF(RAND()<2,A1,A2)",
      "",
    ].forEach((formula) => assert.deepEqual(decisionSpans(formula, reader), [], formula));
  });
});

describe("topLevelCalls", () => {
  const texts = (formula: string): string[] => topLevelCalls(formula).map(({ start, end }) => formula.slice(start, end));

  it("finds the calls outside every call and array, in order, brackets that group looked into", () => {
    assert.deepEqual(texts('RAND()+IF(RAND()<2,A1,"(")&Sheet2!A1&T.TEST(A1:A2,B1:B2,1,1)'), ["RAND()", 'IF(RAND()<2,A1,"(")', "T.TEST(A1:A2,B1:B2,1,1)"]);
    assert.deepEqual(texts("SUM((IF(RAND()<2,A1)+1)*{1,ABS(2)})"), ["SUM((IF(RAND()<2,A1)+1)*{1,ABS(2)})"]);
    assert.deepEqual(texts("((IF(RAND()<2,A1)+1)*{1,ABS(2)})"), ["IF(RAND()<2,A1)"]);
    assert.deepEqual(texts("税IF(1)+ABS(1)"), ["税IF(1)", "ABS(1)"]);
    assert.deepEqual(texts(`1+${" ".repeat(SPACES)}IF(RAND()<2,A1,A2)+ABS(1)`), ["IF(RAND()<2,A1,A2)", "ABS(1)"]);
  });

  it("leaves out calls in arrays, beside a range operator, and all of a formula with a call left open", () => {
    ["A1:INDEX(A1:A3,2)", "INDEX(A1:A3,2) : A5", "(INDEX(A1:A3,2)):A5", "A1:(INDEX(A1:A3,2))", "IF(RAND()<2,A1", "RAND()+IF(1", "{1,ABS(2)}", ""].forEach(
      (formula) => assert.deepEqual(texts(formula), [], formula),
    );
  });
});
