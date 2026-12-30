// A catcher, or a choosing call reading it as a deciding argument, over a range ending at a drawn choice that passes an
// INDEX or a slice decides the choice once, as a LET binding the decision does.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { liftedOnce, readsChoiceEndsItself } from "../../src/engine/liftedOnce.ts";
import { endsRangeBesideCell, isDrawnChoice, readsDrawnChoiceEnds, standsAsWholeFormula, type ChoiceEndReading } from "../../src/engine/drawnChoiceEnds.ts";

// A1:A5 hold 2, 5, 7, 11, 13; the formula sits in C1 of sheet S, beside a sheet T.
const VALUES = [2, 5, 7, 11, 13];
const OTHER_SHEET = { name: "T", data: [[{ v: 3 }, { v: 4 }, { v: 6 }]] };
const DRAWS = ["RAND", "RANDBETWEEN"];
const ITERATIONS = 5;
const SPILL_ROWS = [0, 1, 2];
const BLOCKER = 42;
// What a cell shows once calculated: a value, or null where it is blank.
type Shown = CellValue | null;

/** What C1:C3 of sheet S hold once `formula` in C1 is calculated, iterating loops where `iterate`, with `c2` in C2. */
function spillOf(formula: string, iterate = false, c2: number | null = null): Shown[] {
  const data = VALUES.map((v, row) => [{ v }, { v: null }, { v: row === 0 ? formula : row === 1 ? c2 : null }]);
  const sheet = iterate ? { name: "S", data, iterativeCalculation: { enabled: true, maxIterations: ITERATIONS } } : { name: "S", data };
  const [calculated] = new SpreadsheetEngine().calculateWorkbook([sheet, OTHER_SHEET]);
  return SPILL_ROWS.map((row) => calculated?.data[row]?.[2] ?? null);
}

/** What `formula` answers in C1 of sheet S, iterating loops where `iterate`. */
const answerOf = (formula: string, iterate = false): Shown => spillOf(formula, iterate)[0] ?? null;

/** What `formula` answers and how many times RAND and RANDBETWEEN are called while it is calculated. */
function drawnAnswer(formula: string, iterate = false): { answer: Shown; draws: number } {
  const definitions = DRAWS.map((name) => functionRegistry.get(name));
  const calls: number[] = [];
  definitions.forEach((definition) => {
    assert.ok(definition);
    functionRegistry.register({ ...definition, handler: (args, context) => (calls.push(1), definition.handler(args, context)) });
  });
  try {
    return { answer: answerOf(formula, iterate), draws: calls.length };
  } finally {
    definitions.forEach((definition) => definition && functionRegistry.register(definition));
  }
}

/** `formula` with its first `RAND()` bound by a LET as `r`. */
const boundForm = (formula: string): string => `=LET(r,RAND(),${formula.slice(1).replace("RAND()", "r")})`;

// Each passed call beside the cell it picks.
const PASSED: readonly (readonly [string, string])[] = [
  ["INDEX(A1:C2,1,1)", "A1"],
  ["TAKE(A1:A2,1)", "A1"],
  ["INDEX(A1:C2,1,3)", "C1"],
  ["DROP(A1:A2,1)", "A2"],
];
// Choices whose decision draws by RAND, each passing `x`.
const CHOICES = ["IF(RAND()<2,x)", "IFS(RAND()<2,x)", "IF(RAND()<2,x,A4)", "SWITCH(RAND()<2,TRUE,x,A4)", "CHOOSE(RAND()+1,x,A4)"];
const READERS = ["IFERROR(%,99)", "IFNA(%,99)", "IF(%,1,2)", "CHOOSE(%,1,2)", "SWITCH(%,2,1,3)", "IFS(%,1)", "IFS(FALSE,1,%,2)", "SWITCH(1,%,1,2)"];
const RANGES = ["x:A3", "A1:x", "(x):A1"];

/** Each reader around each range with `passed` in place of `x`. */
const formulasPassing = (choice: string, passed: string): string[] =>
  READERS.flatMap((reader) => RANGES.map((range) => `=${reader.replace("%", range.replace("x", choice.replace("x", passed)))}`));

describe("a catcher or a choosing call over a range ending at a drawn choice", () => {
  it("decides the issue's rows once, as their LET form does, keeping their answers", () => {
    const rows: readonly (readonly [string, CellValue])[] = [
      ["=IFERROR(IF(RAND()<2,INDEX(A1:C2,1,1)):A3,99)", 99],
      ["=IFERROR(IF(RAND()<2,TAKE(A1:A2,1)):A3,99)", 99],
      ["=IFNA(IF(RAND()<2,INDEX(A1:C2,1,1)):A3,99)", "#VALUE!"],
      ["=IFERROR(IF(RAND()<2,INDEX(A1:C2,1,3)):A3,99)", "#REF!"],
      ["=IFERROR(IF(RAND()<2,TAKE(A1:C2,1,1)):A3,99)", "#REF!"],
      ["=IF(IF(RAND()<2,INDEX(A1:C2,1,1)):A3,1,2)", "#VALUE!"],
      ["=CHOOSE(IF(RAND()<2,INDEX(A1:C2,1,1)):A1,1,2)", 2],
      ["=SWITCH(IF(RAND()<2,INDEX(A1:C2,1,1)):A1,2,1,3)", 1],
      ["=IFS(IF(RAND()<2,INDEX(A1:C2,1,1)):A1,1)", 1],
    ];
    rows.forEach(([formula, answer]) => {
      const drawn = drawnAnswer(formula);
      assert.deepEqual(drawn.answer, answer, formula);
      assert.equal(drawn.draws, drawnAnswer(boundForm(formula)).draws, formula);
    });
  });

  it("draws as the LET form and answers as the choice passing the cell it picks, iterating or not", () => {
    [false, true].forEach((iterate) =>
      PASSED.forEach(([passed, cell]) =>
        CHOICES.forEach((choice) => {
          const written = formulasPassing(choice, cell);
          formulasPassing(choice, passed).forEach((formula, at) => {
            const drawn = drawnAnswer(formula, iterate);
            assert.deepEqual(drawn.answer, answerOf(written[at] ?? "", iterate), formula);
            assert.equal(drawn.draws, drawnAnswer(boundForm(formula), iterate).draws, formula);
          });
        }),
      ),
    );
  });
});

describe("a drawn slice whose source reaches a cell that reads the formula", () => {
  it("answers as the slice written alone and as the same choice under SUM, reading the picked cell only", () => {
    const sheet = (formula: string): Shown => {
      const data = VALUES.map((v, row) => [{ v: row === 1 ? "=C1" : v }, { v: null }, { v: row === 0 ? formula : null }]);
      return new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[2] ?? null;
    };
    const drawn = withScriptedDraws([], () => sheet("=IFERROR(IF(RAND()<2,TAKE(A1:A2,1)):A1,99)"));
    assert.deepEqual(drawn, { answer: sheet("=IFERROR(TAKE(A1:A2,1):A1,99)"), draws: 1 });
    assert.equal(drawn.answer, withScriptedDraws([], () => sheet("=SUM(IF(RAND()<2,TAKE(A1:A2,1)):A1)")).answer);
  });
});

describe("a drawn slice picking a cell that reads the formula", () => {
  it("keeps main's reading: the loop's error, drawing as main does", () => {
    const sheet = (formula: string): Shown => {
      const data = VALUES.map((v, row) => [{ v: row === 0 ? "=C1" : v }, { v: null }, { v: row === 0 ? formula : null }]);
      return new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[2] ?? null;
    };
    const script = [0.1, 0.1, 0.1, 0.1, 0.9, 0.1];
    const pinned: readonly (readonly [string, number])[] = [
      ["=IFERROR(IF(RAND()<0.5,INDEX(A1:A2,1),A2):A2,99)", 12],
      ["=IF(IF(RAND()<0.5,TAKE(A1:A2,1),A2):A2,1,2)", 12],
    ];
    pinned.forEach(([formula, draws]) =>
      assert.deepEqual(
        withScriptedDraws(script, () => sheet(formula)),
        { answer: "#REF!", draws },
        formula,
      ),
    );
  });
});

describe("two drawn choices ending ranges in one call", () => {
  it("reads two drawn ends in one call as the same choices passing the cells they pick written, spilling or blocked", () => {
    const pairs: readonly (readonly [string, string])[] = [
      ["=IFERROR(IF(RAND()<2,INDEX(A1:C2,1,1)):A3,IF(RAND()<2,DROP(A1:A2,1)):A3)", "=IFERROR(IF(RAND()<2,A1):A3,IF(RAND()<2,A2):A3)"],
      ["=IF(IF(RAND()<2,INDEX(A1:C2,1,1)):A1,IF(RAND()<2,TAKE(A1:A2,1)):A1,2)", "=IF(IF(RAND()<2,A1):A1,IF(RAND()<2,A1):A1,2)"],
    ];
    pairs.forEach(([formula, written]) =>
      [null, BLOCKER].forEach((c2) =>
        assert.deepEqual(
          withScriptedDraws([], () => spillOf(formula, false, c2)),
          withScriptedDraws([], () => spillOf(written, false, c2)),
          formula,
        ),
      ),
    );
  });
});

describe("a drawn choice ending a range, decided one way or the other, or answering more than one cell", () => {
  // A cycle through its own cell calculates C1 again, drawing anew each time, so the written cell is the oracle here.
  it("keeps the first decision whichever way it goes, drawing, spilling and blocked as the choice passing the cell it picks", () => {
    const scripts = [
      [0.1, 0.9],
      [0.9, 0.1],
    ];
    const decided = ["IF(RAND()<0.5,x,A2)", "SWITCH(RAND()<0.5,TRUE,x,A2)", "IFS(RAND()<0.5,x,TRUE,A2)"];
    scripts.forEach((script) =>
      [null, BLOCKER].forEach((c2) =>
        PASSED.forEach(([passed, cell]) =>
          decided.forEach((choice) => {
            const written = formulasPassing(choice, cell);
            formulasPassing(choice, passed).forEach((formula, at) => {
              const read = (text: string): { answer: Shown[]; draws: number } => withScriptedDraws(script, () => spillOf(text, false, c2));
              assert.deepEqual(read(formula), read(written[at] ?? ""), formula);
            });
          }),
        ),
      ),
    );
  });

  it("leaves a choice that may answer a table, a value or a calculated slice to the lift, spill and draws alike", () => {
    const pinned: readonly (readonly [string, Shown[], number])[] = [
      ["=IFERROR(IF(RAND()<2,TAKE(A1:A5,2)):A3,99)", [99, 99, null], 1],
      ["=IFERROR(IF(RAND()<2,INDEX(A1:B2,0,1)):A3,99)", [99, 99, null], 1],
      ["=IFERROR(IF(RAND()<2,DROP(A1:A5,3)):A3,99)", [99, 99, null], 1],
      ["=IFERROR(IF(RAND()<2,TAKE(A1:A5,1+0)):A3,99)", [99, null, null], 4],
      ["=IFERROR(IF(RAND()<2,INDEX(A1:C2,1,1),7):A3,99)", [99, null, null], 2],
      ["=IFERROR(IFS(RAND()<2,INDEX(A1:A5,1),A1:A2,A2):A3,99)", [99, 99, null], 2],
      ["=IFERROR(SWITCH(RAND()<2,A1:A2,A1,A2):A3,99)", [99, 99, null], 2],
      ["=IFERROR(IF(RAND()<2,TAKE((A1:A5),1),A2):A3,99)", [99, null, null], 4],
      ["=IFERROR(IF(RAND()<2,DROP((A1:A5),-4),A2):A3,99)", [99, null, null], 4],
      ["=IFERROR(CHOOSE(RAND()+2,INDEX(A1:A5,1),TAKE(A1:A5,2)):A3,99)", [99, 99, null], 1],
    ];
    pinned.forEach(([formula, spill, draws]) => {
      assert.deepEqual(
        withScriptedDraws([], () => spillOf(formula)),
        { answer: spill, draws },
        formula,
      );
      const blocked = spill[1] === null ? [spill[0], BLOCKER, null] : ["#SPILL!", BLOCKER, null];
      assert.deepEqual(
        withScriptedDraws([], () => spillOf(formula, false, BLOCKER)),
        { answer: blocked, draws },
        formula,
      );
    });
  });

  it("keeps the lift where the rule does not reach", () => {
    const pinned: readonly (readonly [string, CellValue, number])[] = [
      ["=SUMPRODUCT(IFERROR(IF(RAND()<2,INDEX(A1:C2,1,1)):A3,99))", 99, 2],
      ["=IFERROR(IF(RAND()<2,INDEX(A1:C2,1,1)):T!A3,99)", 99, 2],
      ["=IFERROR(IF(RAND()<2,INDEX(A1:C2,1,1)):A3,B1:B2)", 0, 1],
      ["=IFERROR(IF(RAND()<2,INDEX(A1:A5,RANDBETWEEN(1,1))):A3,99)", 99, 4],
    ];
    pinned.forEach(([formula, answer, draws]) => assert.deepEqual(drawnAnswer(formula), { answer, draws }, formula));
  });
});

// Each function's argument counts, as a registry and IFS's pairs would give them.
const COUNTS: Readonly<Record<string, (count: number) => boolean>> = {
  RAND: (count) => count === 0,
  RANDBETWEEN: (count) => count === 2,
  IF: (count) => count >= 2 && count <= 3,
  IFS: (count) => count >= 2 && count % 2 === 0,
  IFERROR: (count) => count === 2,
  CHOOSE: (count) => count >= 2,
  IFNA: (count) => count === 2,
  SWITCH: (count) => count >= 3,
  INDEX: (count) => count >= 2 && count <= 4,
  TAKE: (count) => count >= 2 && count <= 3,
  DROP: (count) => count >= 2 && count <= 3,
  SUM: (count) => count >= 1,
  SEQUENCE: (count) => count >= 1 && count <= 4,
  NOW: (count) => count === 0,
};
// B9 stands for a cell holding a formula; every other cell holds a written value.
const FORMULA_CELL = { row: 8, col: 1 };
const READING: ChoiceEndReading = {
  takesArguments: (name, count) => COUNTS[name]?.(count) ?? false,
  holdsWrittenValue: (cell) => cell.row !== FORMULA_CELL.row || cell.col !== FORMULA_CELL.col,
};
const CHOICE = "IF(RAND()<2,INDEX(A1:C2,1,1))";

describe("isDrawnChoice", () => {
  it("accepts a choice drawn by RAND or RANDBETWEEN alone, answering one cell, whose other arguments are one value each", () => {
    [
      CHOICE,
      "if(rand()<A1,A2,A3)",
      "IFS(RAND()<2,A1,TRUE,A2)",
      "CHOOSE(RANDBETWEEN(1,2),A1,TAKE(A1:A2,-1))",
      "SWITCH(RAND()<2,TRUE,TAKE(A1:A5,-1),DROP(A1:A2,1))",
      'SWITCH(RAND()<2,TRUE,A1,"x",A2,-1.5,A3,A4)',
      "IFS(RAND()<2,A1,B1,A2,FALSE,A3)",
    ].forEach((text) => assert.equal(isDrawnChoice(text, READING), true, text));
  });

  it("refuses an undrawn, miscounted, spaced or otherwise drawn choice, or one that may answer other than one cell", () => {
    [
      "IF(TRUE,A1)",
      "IF(NOW()>0,A1)",
      "IF(SUM(A1)+RAND()<2,A1)",
      "IF(RAND()<A1#,A1)",
      "IF(RAND()<2,IF(TRUE,A1))",
      "IF(RAND()<2,A1,7)",
      "IF(RAND()<2,TAKE(A1:A5,2))",
      "IF(RAND()<2,TAKE(A1:A5,1+0))",
      "IF(RAND()<2,XFE1)",
      "SWITCH(RAND()<2,TRUE,A1,A2:A3)",
      "IFS(RAND()<2,A1,RAND()<2,A2)",
      "IFS(RAND()<2,A1,A1:A2,A2)",
      "IFS(RAND()<2,A1,{TRUE},A2)",
      "IFS(RAND()<2,A1,SEQUENCE(1),A2)",
      "IFS(RAND()<2,A1,(B1),A2)",
      "IFS(RAND()<2,A1,TRUE,A1:A2)",
      "SWITCH(RAND()<2,A1:A2,A1,A2)",
      "SWITCH(RAND()<2,TRUE,A1:A2,A1)",
      "IF(RAND()<2,TAKE((A1:A5),1))",
      "IF(RAND()<2,B9)",
      "IF(RAND()<2,INDEX(B1:B9,9))",
      "IF(RAND()<2,A1,TAKE(B1:C9,-1,1))",
      "IFERROR(RAND(),INDEX(A1:A2,1))",
      "IFNA(RAND(),TAKE(A1:A2,1))",
      "IF(RAND()<2,A1,A2,A3)",
      "IFS(RAND()<2,A1,TRUE)",
      "IF (RAND()<2,A1)",
      "IF(RAND ()<2,A1)",
      "IF(RAND()<foo,A1)",
      "IF(RAND()<{2},A1)",
      "IF(RAND()<2%,A1)",
      "IF(RAND()<A1:A2,A1)",
      "IF(RAND()<2,INDEX(A1:A5,RANDBETWEEN(1,1)))",
      "IFERROR(A1,RAND())",
      "INDEX(A1:C2,1,1)",
      "IF(RAND()<2,A1)+0",
      "",
    ].forEach((text) => assert.equal(isDrawnChoice(text, READING), false, text));
  });
});

describe("endsRangeBesideCell", () => {
  it("accepts the choice and one cell joined by ':', brackets aside", () => {
    [`${CHOICE}:A3`, `A1:${CHOICE}`, `(${CHOICE}):$A$1`, ` ((${CHOICE}):A3) `].forEach((argument) =>
      assert.equal(endsRangeBesideCell(argument, CHOICE), true, argument),
    );
  });

  it("refuses a space beside ':', a sheet, another end, more written there or another choice", () => {
    [
      `${CHOICE} :A3`,
      `${CHOICE}: A3`,
      `${CHOICE}:T!A3`,
      `${CHOICE}:A1:A2`,
      `${CHOICE}:A3+0`,
      `${CHOICE}:XFE1`,
      `${CHOICE}:A1048577`,
      `${CHOICE}:INDEX(A1:A5,3)`,
      CHOICE,
      "IF(RAND()<2,A1):A3",
    ].forEach((argument) => assert.equal(endsRangeBesideCell(argument, CHOICE), false, argument));
  });
});

describe("readsDrawnChoiceEnds", () => {
  const operand = (call: string, text = CHOICE): { kind: string; start: number; end: number; text: string } => {
    const start = call.indexOf(text);
    return { kind: "call", start, end: start + text.length, text };
  };

  it("reads a catcher or choosing call lifted only over drawn choices ending ranges", () => {
    [`IFERROR(${CHOICE}:A3,99)`, `IF(A1:${CHOICE},1,2)`, `IFS(FALSE,1,${CHOICE}:A1,2)`].forEach((call) =>
      assert.equal(readsDrawnChoiceEnds(call, [operand(call)], READING), true, call),
    );
    const other = "IF(RAND()<2,A2)";
    const both = `IFERROR(${CHOICE}:A3,${other}:A3)`;
    assert.equal(readsDrawnChoiceEnds(both, [operand(both), operand(both, other)], READING), true);
    const tabled = `IFERROR(${CHOICE}:A3,IF(RAND()<2,A1:A2):A3)`;
    assert.equal(readsDrawnChoiceEnds(tabled, [operand(tabled), operand(tabled, "IF(RAND()<2,A1:A2)")], READING), false);
  });

  it("lifts another call, a miscounted one, one naming a sheet, a range operand and no operand at all", () => {
    [`SUM(${CHOICE}:A3)`, `IFERROR(${CHOICE}:A3,99,1)`, `IFERROR(${CHOICE}:A3,T!A1)`, `IFERROR(${CHOICE}:A3+0,99)`, `IFERROR (${CHOICE}:A3,99)`].forEach(
      (call) => assert.equal(readsDrawnChoiceEnds(call, [operand(call)], READING), false, call),
    );
    const call = `IFERROR(${CHOICE}:A3,B1:B2)`;
    const range = { kind: "range", start: call.indexOf("B1:B2"), end: call.indexOf("B1:B2") + "B1:B2".length, text: "B1:B2" };
    assert.equal(readsDrawnChoiceEnds(call, [operand(call), range], READING), false);
    assert.equal(readsDrawnChoiceEnds(call, [], READING), false);
  });
});

describe("readsChoiceEndsItself", () => {
  const OWN = { row: 0, col: 2 };
  const readsItself = (call: string, writtenValuesOnly: (range: string) => boolean = () => true): boolean =>
    readsChoiceEndsItself(call, liftedOnce(call.slice(0, call.indexOf("(")), call), { rootFormula: `=${call}`, currentCell: OWN, writtenValuesOnly });

  it("reads a whole formula the registry counts as given, over the operands the lift finds", () => {
    ["IFS(IF(RAND()<2,TAKE(A1:A2,1)):A1,1)", "IFERROR(IF(RAND()<2,INDEX(A1:C2,1,1)):A3,99)"].forEach((call) => assert.equal(readsItself(call), true, call));
  });

  it("lifts IFS given an odd count, a count the registry's bounds alone allow", () => {
    assert.equal(readsItself("IFS(IF(RAND()<2,TAKE(A1:A2,1)):A1,1,TRUE)"), false);
  });

  it("asks the sheet whether each picked cell holds a written value, the formula's own cell aside", () => {
    const asked: string[] = [];
    const writtenSaveA1 = (reference: string): boolean => (asked.push(reference), reference !== "A1:A1");
    assert.equal(readsItself("IFERROR(IF(RAND()<2,INDEX(A1:C2,1,1),A4):A3,99)", writtenSaveA1), false);
    assert.equal(readsItself("IFERROR(IF(RAND()<2,INDEX(A1:C2,2,1),A4):A3,99)", writtenSaveA1), true);
    assert.equal(
      readsItself("IFERROR(IF(RAND()<2,INDEX(A1:C2,1,3)):A3,99)", () => false),
      true,
    );
    assert.deepEqual(asked, ["A1:A1", "A2:A2", "A4:A4"]);
  });
});

describe("standsAsWholeFormula", () => {
  it("accepts the cell's formula as written, a logical's spelling aside", () => {
    assert.equal(standsAsWholeFormula("IFS(false,1,A1:A2,2)", "=IFS(FALSE,1,A1:A2,2)"), true);
    assert.equal(standsAsWholeFormula(" IFERROR(A1,1) ", "IFERROR(A1,1)"), true);
  });

  it("refuses a piece of a larger formula and a call read with no root formula", () => {
    assert.equal(standsAsWholeFormula("IFERROR(A1,1)", "=SUMPRODUCT(IFERROR(A1,1))"), false);
    assert.equal(standsAsWholeFormula("IFERROR(A1,1)", undefined), false);
  });
});
