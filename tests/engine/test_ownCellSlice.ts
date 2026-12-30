// A drawn choice beside ':' passing a TAKE or DROP whose source holds the formula's own cell answers as that slice
// written there, and draws its decision as often as a LET binding it does.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { isOwnCellSlice, writesOwnCellSlice, type SliceReading } from "../../src/engine/ownCellSlice.ts";

// A1:A5 hold 2, 5, 7, 11, 13; the formula sits in C1 of sheet S, beside a sheet T.
const VALUES = [2, 5, 7, 11, 13];
const OTHER_SHEET = { name: "T", data: [[{ v: 3 }, { v: 4 }, { v: 6 }]] };
const DRAWS = ["RAND", "RANDBETWEEN"];

/** What `formula` answers in C1 of sheet S, iterating loops where `iterate`. */
function answerOf(formula: string, iterate = false): CellValue {
  const data = VALUES.map((v, row) => [{ v }, { v: null }, { v: row === 0 ? formula : null }]);
  const sheet = iterate ? { name: "S", data, iterativeCalculation: { enabled: true, maxIterations: 5 } } : { name: "S", data };
  const [calculated] = new SpreadsheetEngine().calculateWorkbook([sheet, OTHER_SHEET]);
  return calculated?.data[0]?.[2] ?? null;
}

/** What `formula` answers and how many times RAND and RANDBETWEEN are called while it is calculated. */
function drawnAnswer(formula: string, iterate = false): { answer: CellValue; draws: number } {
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

// Own-cell slices: each source holds C1.
const OWN_CELL_SLICES = ["TAKE(A1:C2,1,1)", "DROP(A1:C2,1,2)", "TAKE(C1:C2,1)", "TAKE((A1:C2),1,1)", "TAKE(S!A1:C2,1,1)", "take($a$1:$c$5,-1)"];
// Choices whose decision draws, each passing `x`, beside the same choice with its decision bound by a LET.
const DRAWN_CHOICES: readonly (readonly [string, string])[] = [
  ["IF(RAND()<2,x)", "IF(r<2,x)"],
  ["IF(RAND()>2,A4,x)", "IF(r>2,A4,x)"],
  ["CHOOSE(RANDBETWEEN(1,1),x,A4)", "CHOOSE(INT(r)+1,x,A4)"],
  ["IFS(RAND()<2,x)", "IFS(r<2,x)"],
];
const READERS = ["SUM(%)", "ROWS(%)", "ISREF(%)", "COUNTBLANK(%)", 'COUNTIF(%,">0")', "OFFSET(%,0,0)", "MATCH(5,%,0)", "XMATCH(5,%)", "IFERROR(SUM(%),99)"];
const RANGES = ["x:A3", "A1:x"];

/** Each reader around each range with `passed` in place of `x`. */
const formulasPassing = (passed: string): string[] => READERS.flatMap((reader) => RANGES.map((range) => `=${reader.replace("%", range.replace("x", passed))}`));

describe("a drawn choice beside ':' passing a slice that holds its own cell", () => {
  it("answers the issue's rows as before, drawing as a LET binding the decision does", () => {
    ["=SUM(IF(RAND()<2,TAKE(A1:C2,1,1)):A3)", "=ROWS(IF(RAND()<2,TAKE(A1:C2,1,1)):A3)"].forEach((formula) => {
      const bound = formula.replace("=", "=LET(r,RAND(),").replace("RAND()<2", "r<2") + ")";
      assert.deepEqual(drawnAnswer(formula), drawnAnswer(bound), formula);
      assert.equal(drawnAnswer(formula).answer, "#REF!", formula);
    });
  });

  it("answers as the slice written in its place and draws as the LET form, iterating or not", () => {
    [false, true].forEach((iterate) =>
      OWN_CELL_SLICES.forEach((slice) =>
        DRAWN_CHOICES.forEach(([choice, boundChoice]) => {
          const chosen = formulasPassing(choice.replace("x", slice));
          const written = formulasPassing(slice);
          const bound = formulasPassing(boundChoice.replace("x", slice)).map((formula) => formula.replace("=", "=LET(r,RAND(),") + ")");
          chosen.forEach((formula, at) => {
            const drawn = drawnAnswer(formula, iterate);
            assert.deepEqual(drawn.answer, answerOf(written[at] ?? "", iterate), formula);
            assert.deepEqual(drawn, drawnAnswer(bound[at] ?? "", iterate), formula);
          });
        }),
      ),
    );
  });

  it("under a catcher or as a deciding argument, draws as the same choice passing an INDEX of its own cell does", () => {
    const readers = ["IFERROR(%,99)", "IFNA(%,99)", "SUM(IFERROR(%,A2):A3)", "IF(%,1,2)", "CHOOSE(%,1,2)", "SWITCH(1,%,1,2)", "IFS(FALSE,1,%,2)"];
    readers.forEach((catcher) =>
      RANGES.forEach((range) => {
        const formula = (passed: string): string => `=${catcher.replace("%", range.replace("x", `IF(RAND()<2,${passed})`))}`;
        const drawn = drawnAnswer(formula("TAKE(A1:C2,1,1)"));
        assert.deepEqual(drawn.answer, answerOf(formula("TAKE(A1:C2,1,1)").replace("IF(RAND()<2,TAKE(A1:C2,1,1))", "TAKE(A1:C2,1,1)")), catcher);
        assert.equal(drawn.draws, drawnAnswer(formula("INDEX(A1:C2,1,3)")).draws, catcher);
      }),
    );
  });

  it("keeps the error of a choosing call miscounted or parted from its bracket", () => {
    const pinned: readonly (readonly [string, CellValue])[] = [
      ["=SUM(IF(RAND()<2,TAKE(A1:C2,1,1),A4,A5):A3)", "#ERROR!"],
      ["=SUM(IFS(RAND()<2,TAKE(A1:C2,1,1),TRUE):A3)", "#ERROR!"],
      ["=SUM(IF(RAND()<2,IF(TRUE,TAKE(A1:C2,1,1),1,2)):A3)", "#ERROR!"],
      ["=IFERROR(SUM(IF(RAND()<2,TAKE(A1:C2,1,1),A4,A5):A3),99)", 99],
    ];
    pinned.forEach(([formula, answer]) => assert.equal(answerOf(formula), answer, formula));
    ["=SUM(A1:IF (RAND()<2,TAKE(A1:C2,1,1),A4))", "=SUM(A1:IF(RAND()<2,IF (TRUE,TAKE(A1:C2,1,1)),A4))"].forEach((formula) =>
      assert.equal(answerOf(formula, true), "#NAME?", formula),
    );
  });

  it("reads a slice not holding its own cell, a calculated position or another call as before", () => {
    assert.deepEqual(drawnAnswer("=SUM(IF(RAND()<2,TAKE(A1:B2,1,1)):A3)"), { answer: 14, draws: 1 });
    assert.deepEqual(drawnAnswer("=SUM(IF(RAND()<2,INDEX(A1:C2,1,3)):A3)"), { answer: "#REF!", draws: 3 });
    ["=SUM(IF(RAND()<2,TAKE(A1:C2,1+0,1)):A3)", "=SUM(IF(RAND()<2,TAKE(A1:C2,1,1,1)):A3)", "=SUM(IF(RAND()<2,ABS(C1)):A3)"].forEach((formula) =>
      assert.equal(drawnAnswer(formula).answer, answerOf(formula.replace("RAND()<2", "TRUE")), formula),
    );
  });
});

describe("isOwnCellSlice", () => {
  const READING: SliceReading = {
    reachesOwnCell: (reference) => ["A1:C2", "S!A1:C2", "A:C"].includes(reference),
    takesArguments: (name, count) => ["TAKE", "DROP"].includes(name) && count >= 2 && count <= 3,
  };

  it("accepts a TAKE or DROP of a written reference holding the own cell at literal positions", () => {
    ["TAKE(A1:C2,1,1)", "drop(A1:C2,-1)", " (TAKE((A1:C2),+1)) ", "TAKE(S!A1:C2,1,1)", "TAKE(A:C,1)"].forEach((text) =>
      assert.equal(isOwnCellSlice(text, READING), true, text),
    );
  });

  it("refuses INDEX, another call, a source missing the own cell, a calculated position and a count not taken", () => {
    [
      "INDEX(A1:C2,1,3)",
      "OFFSET(C1,0,0)",
      "TAKE(A1:B2,1)",
      "TAKE(A1:C2,1+0)",
      "TAKE(A1:C2,1.5)",
      "TAKE(A1:C2,,1)",
      "TAKE(A1:C2)",
      "TAKE(A1:C2,1,1,1)",
      "TAKE({1;2},1)",
      "TAKE((A1,C1),1)",
      "TAKE(A1:C2,1)+0",
      "",
      "C1",
    ].forEach((text) => assert.equal(isOwnCellSlice(text, READING), false, text));
  });
});

describe("writesOwnCellSlice", () => {
  // Each function's argument counts, as a registry and IFS's pairs would give them.
  const COUNTS: Readonly<Record<string, (count: number) => boolean>> = {
    RAND: (count) => count === 0,
    IF: (count) => count >= 2 && count <= 3,
    IFS: (count) => count >= 2 && count % 2 === 0,
    TAKE: (count) => count >= 2 && count <= 3,
  };
  const READING: SliceReading = {
    reachesOwnCell: (reference) => reference === "A1:C2",
    takesArguments: (name, count) => COUNTS[name]?.(count) ?? false,
  };
  const SLICE = "TAKE(A1:C2,1,1)";

  it("writes an own-cell slice chosen by a call written whole", () => {
    ["IF(RAND()<2,%)", "IF(RAND()<2,A4,%)", "IFS(RAND()<2,%)", "IF(RAND()<2,IF(TRUE,%))"].forEach((call) =>
      assert.equal(writesOwnCellSlice(call.replace("%", SLICE), SLICE, READING), true, call),
    );
  });

  it("refuses a miscounted call, one parted from its bracket, and a slice that is not an own-cell one", () => {
    ["IF(RAND()<2,%,A4,A5)", "IFS(RAND()<2,%,TRUE)", "IF (RAND()<2,%)", "IF(RAND()<2,IF (TRUE,%))", "IF(RAND()<2,IF(TRUE,%,1,2))"].forEach((call) =>
      assert.equal(writesOwnCellSlice(call.replace("%", SLICE), SLICE, READING), false, call),
    );
    assert.equal(writesOwnCellSlice("IF(RAND()<2,TAKE(A1:B2,1,1))", "TAKE(A1:B2,1,1)", READING), false);
  });
});
