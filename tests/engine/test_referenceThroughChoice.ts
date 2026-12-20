// A reference answered by IF, IFS, CHOOSE, SWITCH, LET or INDEX is the reference where a function needs
// one (#492): ROW, COLUMN, ROWS, COLUMNS, ISREF, SHEET, FORMULATEXT, and the range operator.
// The generated check: a call through any nesting answers as the reference written directly.
// Rerun with REFERENCE_CHOICE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readingThrough, referenceThrough, type ReadingSteps, type ReferenceSteps } from "../../src/engine/referenceThroughChoice.ts";
import { enclosingCalls } from "../../src/engine/pieceByPieceCalls.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const GRID = Array.from({ length: 9 }, (_, row) => Array.from({ length: 6 }, (_cell, col) => row * 10 + col + 1));
const below = (formula: string) => valueBelow(GRID, formula);

describe("referenceThrough", () => {
  const steps: ReferenceSteps = {
    resolved: (text) => (text === "INDEX(A1:A5,3)" ? "A3" : text === "OFFSET(A1,-1,0)" ? "#REF!" : null),
    chosen: (text) =>
      ({ "IF(TRUE,A5)": "A5", "IF(TRUE,(IF(TRUE,A5)))": "(IF(TRUE,A5))", "IF(TRUE,1)": "1", "IF(TRUE,INDEX(A1:A5,3))": "INDEX(A1:A5,3)" })[text] ?? null,
  };

  it("follows choices and resolves calls to a reference", () => {
    assert.equal(referenceThrough("A5", steps), "A5");
    assert.equal(referenceThrough(" (A1:B2) ", steps), "(A1:B2)");
    assert.equal(referenceThrough("(A1,B2)", steps), "(A1,B2)");
    assert.equal(referenceThrough("IF(TRUE,A5)", steps), "A5");
    assert.equal(referenceThrough("(IF(TRUE,(IF(TRUE,A5))))", steps), "A5");
    assert.equal(referenceThrough("IF(TRUE,INDEX(A1:A5,3))", steps), "A3");
    assert.equal(referenceThrough("OFFSET(A1,-1,0)", steps), "#REF!");
  });

  it("names nothing for a value, an empty argument or text it cannot follow", () => {
    assert.equal(referenceThrough("IF(TRUE,1)", steps), null);
    assert.equal(referenceThrough("", steps), null);
    assert.equal(referenceThrough("   ", steps), null);
    assert.equal(referenceThrough("1+2", steps), null);
    assert.equal(referenceThrough('"A1"', steps), null);
    assert.equal(referenceThrough("IF(FALSE,A5)", steps), null);
  });
});

describe("readingThrough", () => {
  const steps: ReadingSteps = {
    resolved: (text) => (text === "INDEX(A1:A5,3)" ? "A3" : text === "OFFSET(A1,-1,0)" ? "#REF!" : null),
    chosen: (text) =>
      (
        ({
          "IF(TRUE,A5)": { kind: "argument", text: "A5" },
          "IF(TRUE,1+1)": { kind: "argument", text: "1+1" },
          "IF(TRUE,(IF(TRUE,1+1)))": { kind: "argument", text: "(IF(TRUE,1+1))" },
          "LET(x,{1,2},2)": { kind: "value", value: 2 },
          "IF(1/0,A5)": "#DIV/0!",
          "IF(TRUE,LET(x,1,))": { kind: "argument", text: "LET(x,1,)" },
          "LET(x,1,)": { kind: "argument", text: "" },
          "LET(x,A5,x)": { kind: "argument", text: "A5", unreached: "LET(x,A5,x)" },
          "LET(x,9,IF(TRUE,1+1))": { kind: "argument", text: "IF(TRUE,1+1)", unreached: "LET(x,9,IF(TRUE,1+1))" },
          "LET(x,9,LET(x,{1,2},2))": { kind: "argument", text: "LET(x,{1,2},2)", unreached: "LET(x,9,LET(x,{1,2},2))" },
          "LET(x,9,OFFSET(A1,-1,0))": { kind: "argument", text: "OFFSET(A1,-1,0)", unreached: "LET(x,9,OFFSET(A1,-1,0))" },
          "IF(TRUE,LET(x,9,IF(TRUE,1+1)))": { kind: "argument", text: "LET(x,9,IF(TRUE,1+1))" },
          "LET(x,9,IF(TRUE,#DIV/0!))": { kind: "argument", text: "IF(TRUE,#DIV/0!)", unreached: "LET(x,9,IF(TRUE,#DIV/0!))" },
          "IF(TRUE,#DIV/0!)": { kind: "argument", text: "#DIV/0!" },
        }) as const
      )[text] ?? null,
  };

  it("reads a reference, an error code, a decided value or the argument left to calculate", () => {
    assert.deepEqual(readingThrough("IF(TRUE,A5)", steps), { kind: "reference", text: "A5", written: "A5" });
    assert.deepEqual(readingThrough("(A1,B2)", steps), { kind: "reference", text: "(A1,B2)", written: "(A1,B2)" });
    assert.deepEqual(readingThrough("OFFSET(A1,-1,0)", steps), { kind: "reference", text: "#REF!", written: "OFFSET(A1,-1,0)" });
    assert.deepEqual(readingThrough("IF(1/0,A5)", steps), { kind: "reference", text: "#DIV/0!", written: "IF(1/0,A5)" });
    assert.deepEqual(readingThrough("LET(x,{1,2},2)", steps), { kind: "value", value: 2 });
    assert.deepEqual(readingThrough("IF(TRUE,(IF(TRUE,1+1)))", steps), { kind: "operand", text: "1+1" });
    assert.deepEqual(readingThrough(" 1+2 ", steps), { kind: "operand", text: "1+2" });
  });

  it("calculates a choice reaching an argument written empty as the call that reached it", () => {
    assert.deepEqual(readingThrough("IF(TRUE,LET(x,1,))", steps), { kind: "operand", text: "LET(x,1,)" });
  });

  it("reads a LET's calculation only to tell a reference or error code it reaches, calculating the LET for its value", () => {
    const fromLet = (text: string, letText: string) => ({ kind: "reference", text, written: letText, calculatedAs: letText });
    assert.deepEqual(readingThrough("LET(x,A5,x)", steps), fromLet("A5", "LET(x,A5,x)"));
    assert.deepEqual(readingThrough("LET(x,9,OFFSET(A1,-1,0))", steps), fromLet("#REF!", "LET(x,9,OFFSET(A1,-1,0))"));
    assert.deepEqual(readingThrough("LET(x,9,IF(TRUE,#DIV/0!))", steps), fromLet("#DIV/0!", "LET(x,9,IF(TRUE,#DIV/0!))"));
    assert.deepEqual(readingThrough("IF(TRUE,#DIV/0!)", steps), { kind: "operand", text: "#DIV/0!" });
    assert.deepEqual(readingThrough("LET(x,9,IF(TRUE,1+1))", steps), { kind: "operand", text: "LET(x,9,IF(TRUE,1+1))" });
    assert.deepEqual(readingThrough("LET(x,9,LET(x,{1,2},2))", steps), { kind: "operand", text: "LET(x,9,LET(x,{1,2},2))" });
    assert.deepEqual(readingThrough("IF(TRUE,LET(x,9,IF(TRUE,1+1)))", steps), { kind: "operand", text: "LET(x,9,IF(TRUE,1+1))" });
  });

  it("reads nothing for an argument written empty", () => {
    assert.equal(readingThrough("", steps), null);
    assert.equal(readingThrough("   ", steps), null);
  });
});

const CALL_NAMES = ["SUM", "if", "LET", "x.y", "_a", ""];
const ENCLOSING_CASES = 300;
const MAX_STEPS = 12;
// The share of steps that open a call, and (up to the second bound) that close a bracket.
const OPENS_BELOW = 0.4;
const CLOSES_BELOW = 0.75;
const enclosingSeed = Number(process.env["ENCLOSING_SEED"] ?? Date.now() % 1_000_000);

interface BracketStep {
  written: string;
  /** Where the step starts, and the calls holding that position (outermost first). */
  at: number;
  open: string[];
}

/** Text written a step at a time: a call opened (`NAME(`), a bracket closed (more than are open, at
 *  times), or a plain character; each step notes the calls left open before it, and an empty last
 *  step those open at the end. Every position inside a step is held by the calls open before it:
 *  a call's own bracket is its step's last character. */
function generatedBrackets(random: Random): BracketStep[] {
  const open: string[] = [];
  const state = { at: 0 };
  const steps = Array.from({ length: 1 + Math.floor(random() * MAX_STEPS) }, (): BracketStep => {
    const step = { at: state.at, open: [...open] };
    const choice = random();
    const name = pick(random, CALL_NAMES);
    const written = choice < OPENS_BELOW ? `${name}(` : choice < CLOSES_BELOW ? ")" : pick(random, ["1", ",", " ", "+"]);
    if (choice < OPENS_BELOW) open.push(name.toUpperCase());
    else if (choice < CLOSES_BELOW) open.pop();
    state.at += written.length;
    return { ...step, written };
  });
  return [...steps, { at: state.at, open, written: "" }];
}

/** Each position of `step` (its start, for the empty last step) with the calls holding it. */
const positionsOf = (step: BracketStep): number[] => Array.from({ length: Math.max(1, step.written.length) }, (_, offset) => step.at + offset);

describe("enclosingCalls", () => {
  it("names the calls holding a position, outermost first", () => {
    const text = "SUM(A1:IF(c,LET(x,1,A2:CHOOSE(x,B1)),0))";
    assert.deepEqual(enclosingCalls(text, text.indexOf("CHOOSE")), ["SUM", "IF", "LET"]);
    assert.deepEqual(enclosingCalls(text, text.indexOf("IF")), ["SUM"]);
    assert.deepEqual(enclosingCalls(text, 0), []);
    assert.deepEqual(enclosingCalls("1+(2*IF(", 4), [""]);
  });

  it(`names, at every position of generated text, the calls opened and not yet closed (seed ${enclosingSeed})`, () => {
    const random = seededRandom(enclosingSeed);
    Array.from({ length: ENCLOSING_CASES }).forEach(() => {
      const steps = generatedBrackets(random);
      const text = steps.map((step) => step.written).join("");
      steps.forEach((step) =>
        positionsOf(step).forEach((at) => assert.deepEqual(enclosingCalls(text, at), step.open, `seed ${enclosingSeed}: ${text} at ${at}`)),
      );
    });
  });
});

describe("the issue's formulas", () => {
  it("read the reference a choosing call or INDEX answers", () => {
    assert.equal(below("=ROW(IF(TRUE,A5))"), 5);
    assert.equal(below("=COLUMN(CHOOSE(2,A1,C1))"), 3);
    assert.equal(below("=ROW(IFS(FALSE,A1,TRUE,A4))"), 4);
    assert.equal(below("=ROW(SWITCH(2,1,A1,2,A3))"), 3);
    assert.equal(below("=ROW(LET(x,A4,x))"), 4);
    assert.equal(below("=ROW(INDEX(A1:A5,3))"), 3);
    assert.equal(below("=SUM(ROW(IF(TRUE,A2:A4)))"), 9);
    assert.equal(below("=ISREF(IF(TRUE,A1))"), true);
    assert.equal(below("=ISREF(INDEX(A1:A5,3))"), true);
    assert.equal(below("=SHEET(CHOOSE(1,A1))"), 1);
    assert.equal(below("=FORMULATEXT(IF(TRUE,A1))"), "#N/A");
    assert.equal(below("=SUM(IF(TRUE,A1):A3)"), 1 + 11 + 21);
    assert.equal(below("=SUM(A1:CHOOSE(2,A2,A3))"), 1 + 11 + 21);
    assert.equal(below("=SUM(A1:IF(TRUE,INDEX(A1:A5,3),A4))"), 1 + 11 + 21);
    assert.equal(below("=SUM(IF(TRUE,INDEX(A1:A5,3),A4):A4)"), 21 + 31);
    assert.equal(below("=SUM(A1:CHOOSE(1,INDEX(A1:A5,9)))"), "#REF!");
  });

  it("keep a value, an error and a branch not taken as they were", () => {
    assert.equal(below("=ISREF(IF(TRUE,1))"), false);
    assert.equal(below("=ISREF(IF(FALSE,A1))"), false);
    assert.equal(below("=ROW(CHOOSE(3,A1,A2))"), "#VALUE!");
    assert.equal(below("=ROW(IF(1/0,A1))"), "#DIV/0!");
    assert.equal(below("=IF(FALSE,SUM(A1:CHOOSE(1/0,A2,A3)),7)"), 7);
    assert.equal(below("=LET(x,2,SUM(A1:CHOOSE(x,A2,A3)))"), 1 + 11 + 21);
  });
});

const baseSeed = Number(process.env["REFERENCE_CHOICE_SEED"] ?? Date.now() % 1_000_000);
const DECOYS = ["B2", "F9", "C3:D4", "7", '"x"', "1/0"];

/** A reference on the grid: a cell, or a range of a few cells. */
function targetOf(random: Random): string {
  const [row, col] = [1 + Math.floor(random() * 6), Math.floor(random() * 4)];
  const cell = `${"ABCD"[col]}${row}`;
  return random() < 0.5 ? cell : `${cell}:${"CDEF"[col]}${row + 2}`;
}

/** A choosing call that answers `inner`, a decoy written in each argument it does not take. */
function wrapped(inner: string, random: Random): string {
  const decoy = pick(random, DECOYS);
  return pick(random, [
    `IF(TRUE,${inner},${decoy})`,
    `IF(1>2,${decoy},${inner})`,
    `CHOOSE(2,${decoy},${inner})`,
    `IFS(FALSE,${decoy},TRUE,${inner})`,
    `SWITCH(3,1,${decoy},3,${inner},${decoy})`,
  ]);
}

// A function reading a reference, and whether it reads one through LET and brackets too: the range
// operator does neither (`A1:(B3)` is not read on main either).
const READERS = [
  { reader: "SUM(ROW(#))", outer: true },
  { reader: "SUM(COLUMN(#))", outer: true },
  { reader: "ROWS(#)", outer: true },
  { reader: "COLUMNS(#)", outer: true },
  { reader: "ISREF(#)", outer: true },
  { reader: "SHEET(#)", outer: true },
  { reader: "SUM(A1:#)", outer: false },
];

/** `nested` as LET's calculation or in brackets, or as it is. LET is outermost only: a LET binding a
 *  LET does not pass a reference on main (`LET(v,LET(w,A3,w),ROW(v))`). */
const outerOf = (nested: string, random: Random): string => pick(random, [nested, `LET(v,${nested},v)`, `(${nested})`]);

describe(`a reference through generated choices (seed ${baseSeed})`, () => {
  it("answers as the reference written directly", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 150 }).forEach(() => {
      const target = targetOf(random);
      const { reader, outer } = pick(random, READERS);
      const chosen = Array.from({ length: 1 + Math.floor(random() * 3) }).reduce<string>((inner) => wrapped(inner, random), target);
      const nested = outer ? outerOf(chosen, random) : chosen;
      if (!outer && target.includes(":")) return;
      const [through, direct] = [reader.replace("#", nested), reader.replace("#", target)];
      assert.deepEqual(below(`=${through}`), below(`=${direct}`), `seed ${baseSeed}: ${through}`);
    });
  });
});
