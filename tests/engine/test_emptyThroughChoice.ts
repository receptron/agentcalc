// An empty cell IF, IFS, IFERROR, IFNA, CHOOSE or SWITCH chooses reads as empty, as written directly
// (#454): Excel's choosing functions answer the reference they choose. Rerun with EMPTY_CHOICE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blankChosen, soleCell, type BlankChoiceReader } from "../../src/engine/blankChoice.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";
import type { FormulaValue } from "../../src/engine/types.ts";

// A1 holds a number, B1 nothing, C1 text; each formula is written in A2.
const ROWS = [[5, "", "t"]];
const below = (formula: string) => valueBelow(ROWS, formula);

describe("an empty cell chosen", () => {
  it("joins as empty text", () => {
    assert.equal(below('=IF(TRUE,B1)&"!"'), "!");
    assert.equal(below('=CHOOSE(1,B1)&"!"'), "!");
    assert.equal(below('=IFS(FALSE,1,TRUE,B1)&"!"'), "!");
    assert.equal(below('=SWITCH(2,1,0,B1)&"!"'), "!");
    assert.equal(below('=IFERROR(1/0,B1)&"!"'), "!");
    assert.equal(below('=IFNA(NA(),B1)&"!"'), "!");
    assert.equal(below('=IF(TRUE,$B$1)&"!"'), "!");
    assert.equal(below('=IF(TRUE,B1,RAND())&"!"'), "!");
    assert.equal(below('=IFERROR(IF(TRUE,B1,RAND()),1)&"!"'), "!");
    assert.equal(below('=IFNA(IF(TRUE,B1,NOSUCH()),1)&"!"'), "!");
  });

  it("through nested choosing calls", () => {
    assert.equal(below('=IF(TRUE,CHOOSE(2,A1,B1))&"!"'), "!");
    assert.equal(below('=IFERROR(IF(TRUE,B1),1)&"!"'), "!");
  });

  it("is read as empty by the functions that tell empty from 0", () => {
    assert.equal(below("=LEN(IF(TRUE,B1))"), 0);
    assert.equal(below("=ISBLANK(IF(TRUE,B1))"), true);
    assert.equal(below("=COUNTBLANK(CHOOSE(1,B1))"), 1);
    assert.equal(below("=COUNTA(IF(TRUE,B1))"), 0);
    assert.equal(below('=IF(TRUE,B1)=""'), true);
  });

  it("is still 0 where a number is read, and shown as 0 when the call is the whole formula", () => {
    assert.equal(below("=IF(TRUE,B1)"), 0);
    assert.equal(below("=IF(TRUE,B1)+1"), 1);
    assert.equal(below("=IF(TRUE,B1)=0"), true);
  });
});

describe("what does not change", () => {
  it("a filled cell, an error chosen, or an error before the choice", () => {
    assert.equal(below('=IF(TRUE,A1)&"!"'), "5!");
    assert.equal(below('=IF(FALSE,B1,C1)&"!"'), "t!");
    assert.equal(below('=IFNA(1/0,B1)&"!"'), "#DIV/0!");
    assert.equal(below('=IF(NA(),B1)&"!"'), "#N/A");
    assert.equal(below("=1/0&IF(TRUE,B1)"), "#DIV/0!");
  });

  it("a call its own checks refuse, as its argument count", () => {
    assert.equal(below('=IF(TRUE,B1,1,2)&"!"'), "#ERROR!");
    assert.equal(below('=IFS(TRUE,B1,TRUE)&"!"'), "#ERROR!");
    assert.equal(below('=IFERROR(B1)&"!"'), "#ERROR!");
    assert.equal(below("=ISBLANK(IFS(TRUE,B1,TRUE))"), false);
  });
});

describe("blankChosen", () => {
  const asked: string[] = [];
  const reader: BlankChoiceReader = {
    evaluate: (text: string): FormulaValue => {
      asked.push(text);
      return text === "TRUE";
    },
    isCellEmpty: (ref: string) => ref.replaceAll("$", "") === "B1",
    namesMissingSheet: (ref: string) => ref.startsWith("XX!"),
    isBuiltIn: (name: string) => ["IF", "CHOOSE", "SUM", "RAND", "RANDBETWEEN", "TODAY"].includes(name),
    mayAnswerTable: () => false,
  };

  it("names the empty cell a choosing call answers", () => {
    assert.equal(blankChosen("IF(TRUE,B1)", reader), "B1");
    assert.equal(blankChosen("(IF(TRUE,(B1)))", reader), "B1");
    assert.equal(blankChosen("IF(FALSE,B1)", reader), null);
    assert.equal(blankChosen("IF(TRUE,(B1:B1))", reader), "B1");
    assert.equal(blankChosen("IF(TRUE,(XX!B1:B1))", reader), null);
    assert.equal(blankChosen("SUM(B1)", reader), null);
  });

  it("evaluates nothing when no argument is an empty cell", () => {
    asked.length = 0;
    assert.equal(blankChosen("IF(TRUE,A1,C1)", reader), null);
    assert.equal(blankChosen("IF(TRUE,IF(TRUE,A1))", reader), null);
    assert.deepEqual(asked, []);
  });

  it("evaluates nothing ahead for a call that may answer differently again", () => {
    asked.length = 0;
    ["IF(RAND()<1,B1)", "IF(TODAY()>0,B1)", "CHOOSE(RANDBETWEEN(1,1),B1)", "IF(MINE(),B1)", "IFERROR(f(1),B1)", "IF(TRUE,IF(RAND()<1,B1))"].forEach((call) =>
      assert.equal(blankChosen(call, reader), null, call),
    );
    assert.deepEqual(asked, ["TRUE"]);
  });

  it("reads ahead past such a call in a branch it does not evaluate", () => {
    assert.equal(blankChosen("IF(TRUE,B1,RAND())", reader), "B1");
    assert.equal(blankChosen("IF(TRUE,B1,f(1))", reader), "B1");
  });

  it("soleCell takes one cell, never a range", () => {
    assert.equal(soleCell(" (S2!A1) "), "S2!A1");
    assert.equal(soleCell("A1:A2"), null);
    assert.equal(soleCell("A1+1"), null);
  });
});

const draws = (formula: string) => valueBelow([[5, "", "t"]], formula);

describe("random draws", () => {
  it("are the same as when the empty cell is not chosen ahead", () => {
    // The draw decides between the empty cell and 1; the second RAND is the formula's second draw either way.
    const chosen = draws('=IF(RAND()<0.5,B1,1)&"|"&RAND()');
    const shown = draws('=IF(RAND()<0.5,0,1)&"|"&RAND()');
    assert.equal(chosen, shown);
  });
});

const baseSeed = Number(process.env["EMPTY_CHOICE_SEED"] ?? Date.now() % 1_000_000);
const CHOICES = [
  "IF(TRUE,#)",
  "IF(FALSE,0,#)",
  "IFS(FALSE,1,TRUE,#)",
  "IFERROR(#,1)",
  "IFERROR(1/0,#)",
  "IFNA(NA(),#)",
  "CHOOSE(2,1,#)",
  "SWITCH(1,2,0,#)",
  "SWITCH(2,2,#)",
];
const READERS = ['#&"!"', '"<"&#', "LEN(#)", "ISBLANK(#)", '#=""', "#=0", "#+1", "COUNTBLANK(#)", "COUNTA(#)", "T(#)", "ISTEXT(#)", "N(#)", 'IF(#="","e","f")'];
const CELLS = ["A1", "B1", "C1"];
const MOST_NESTED = 2;

describe(`a choosing call answers as the cell it chooses, written directly (seed ${baseSeed})`, () => {
  it("for generated calls and readers", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 200 }).forEach(() => {
      const cell = pick(random, CELLS);
      const depth = 1 + Math.floor(random() * MOST_NESTED);
      const chosen = Array.from({ length: depth }).reduce<string>((inner) => pick(random, CHOICES).replace("#", inner), cell);
      const reader = pick(random, READERS);
      const formula = `=${reader.replaceAll("#", chosen)}`;
      assert.deepEqual(below(formula), below(`=${reader.replaceAll("#", cell)}`), `seed ${baseSeed}: ${formula}`);
    });
  });
});
