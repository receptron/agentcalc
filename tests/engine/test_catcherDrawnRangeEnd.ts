// An IFERROR or IFNA whose first argument draws, written beside `:`, is the plain reference it falls back to where it
// catches that argument's value, read from one calculation of it, as the same draw bound by LET is (#689); in an
// argument read only when needed, it draws only where that argument is read.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { functionRegistry } from "../../src/engine/registry.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { spilledColumnBeside, valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

// A1 = 1, A2:A3 blank: the issue's sheet. The formula is written in A4.
const ROWS: StoredCellValue[][] = [[1], [""], [""]];

/** The answer's error code, or the answer itself. */
const shown = (answer: CellValue): CellValue => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

/** How many times RANDBETWEEN's handler runs during `run`, and what `run` answers. */
function drawsDuring<T>(run: () => T): { draws: number; answer: T } {
  const definition = functionRegistry.get("RANDBETWEEN");
  assert.ok(definition);
  const draws = { count: 0 };
  functionRegistry.register({
    ...definition,
    handler: (args, context) => {
      draws.count += 1;
      return definition.handler(args, context);
    },
  });
  try {
    const answer = run();
    return { draws: draws.count, answer };
  } finally {
    functionRegistry.register(definition);
  }
}

/** How many times RANDBETWEEN's handler runs while `formula` is calculated below `ROWS`, and its answer. */
const drawsWhile = (formula: string): { draws: number; answer: CellValue } => drawsDuring(() => shown(valueBelow(ROWS, formula)));

/** `levels` catchers nested in each other's first argument, each falling back to `fallback` beside `:`. */
const nestedCatchers = (levels: number, fallback: string): string =>
  `=${Array.from({ length: levels }).reduce<string>((inner) => `SUM(IFERROR(${inner}/0,${fallback}):A3)`, "RANDBETWEEN(1,1)")}`;

describe("a catcher with a drawn first argument as a range end", () => {
  it("answers as the same draw bound by LET", () => {
    [
      ["=SUM(IFERROR(RANDBETWEEN(1,1)/0,A2):A3)", "=LET(d,RANDBETWEEN(1,1),SUM(IFERROR(d/0,A2):A3))"],
      ["=SUM(IFNA(RANDBETWEEN(1,1)*NA(),A2):A3)", "=LET(d,RANDBETWEEN(1,1),SUM(IFNA(d*NA(),A2):A3))"],
    ].forEach(([written = "", bound = ""]) => assert.deepEqual(drawsWhile(written), drawsWhile(bound), written));
  });

  it("passes a fallback holding a value, on either side of `:`", () => {
    [
      ["=SUM(IFERROR(RANDBETWEEN(1,1)/0,A1):A3)", 1, 1],
      ["=SUM(A1:IFERROR(RANDBETWEEN(1,1)/0,A3))", 1, 1],
      ["=COUNTBLANK(IFERROR(RANDBETWEEN(1,1)/0,A2):A3)", 2, 1],
      ["=SUM(A1:IFERROR(IFERROR(RANDBETWEEN(1,1)/0,A9/0),A3))", 1, 1],
    ].forEach(([formula = "", answer, draws]) => assert.deepEqual(drawsWhile(String(formula)), { draws, answer }, String(formula)));
  });

  it("draws once where it passes no reference, answering the range end's error", () => {
    [
      ["=SUM(IFERROR(RANDBETWEEN(1,1),A2):A3)", "#VALUE!"],
      ["=SUM(IFNA(RANDBETWEEN(1,1)/0,A2):A3)", "#DIV/0!"],
    ].forEach(([formula = "", answer]) => assert.deepEqual(drawsWhile(formula), { draws: 1, answer }, formula));
  });

  it("draws once however deep catchers nest", () => {
    [1, 2, 3, 4].forEach((levels) =>
      ["A1", "A1:A2"].forEach((fallback) => {
        const formula = nestedCatchers(levels, fallback);
        assert.equal(drawsWhile(formula).draws, 1, formula);
      }),
    );
  });

  it("answers as the range written for a fallback holding a number past the doubles, drawing once", () => {
    // ROWS tells a pass apart from main's #NUM! refusal; SUM reads the past-doubles cell as the written range does.
    const readers = ["SUM", "ROWS"];
    [Infinity, Number.NaN].forEach((stored) =>
      readers.forEach((reader) =>
        ["A1", "A1:A1"].forEach((fallback) => {
          const formula = `=${reader}(IFERROR(RANDBETWEEN(1,1)/0,${fallback}):A2)`;
          const written = shown(valueBelow([[stored], [2]], `=${reader}(${fallback}:A2)`));
          assert.deepEqual(
            drawsDuring(() => shown(valueBelow([[stored], [2]], formula))),
            { draws: 1, answer: written },
            `${formula} over ${stored}`,
          );
        }),
      ),
    );
    assert.equal(shown(valueBelow([[Infinity], [2]], "=ROWS(IFERROR(RANDBETWEEN(1,1)/0,A1):A2)")), 2);
  });

  it("draws in an argument read only when needed only where that argument is read", () => {
    const fallback = "SUM(IFERROR(RANDBETWEEN(1,1)/0,A1):A3)";
    [
      [`=XLOOKUP(1,A1:A3,A1:A3,${fallback})`, 1, 0],
      [`=XLOOKUP(9,A1:A3,A1:A3,${fallback})`, 1, 1],
      [`=FILTER(A1:A3,A1:A3>0,${fallback})`, 1, 0],
      [`=FILTER(A1:A3,A1:A3>5,${fallback})`, 1, 1],
    ].forEach(([formula = "", answer, draws]) => assert.deepEqual(drawsWhile(String(formula)), { draws, answer }, String(formula)));
  });
});

describe("a catcher beside `:` among other calls", () => {
  const rows = [[1], [2], [3]];

  it("keeps a draw written to its left in its turn", () => {
    const formula = "=RAND()+SUM(IFERROR(RAND()/0,A1):A3)";
    assert.deepEqual(
      withScriptedDraws([0.3, 0.8], () => valueBelow(rows, formula)),
      { answer: 6.3, draws: 2 },
    );
  });

  it("draws once in an expression lifted over a table, as LET and a drawn IF beside `:` do", () => {
    const pairs = [
      ["=ERROR.TYPE(IFNA(IF(RAND()<0.5,1,1/0),A1):A2+{1;2})", "=LET(r,IF(RAND()<0.5,1,1/0),ERROR.TYPE(IFNA(r,A1):A2+{1;2}))"],
      ["=ISNA(IFNA(IF(RAND()<0.5,1,NA()),A1):A2+{1;2})", "=LET(r,IF(RAND()<0.5,1,NA()),ISNA(IFNA(r,A1):A2+{1;2}))"],
      ["=SUM(IFERROR(RAND()/0,A1):A2+{1;2})", "=SUM(IF(RAND()<2,A1,A3):A2+{1;2})"],
    ];
    [
      [0.3, 0.8],
      [0.8, 0.3],
    ].forEach((script) =>
      pairs.forEach(([formula = "", same = ""]) => {
        const spilled = (text: string) => withScriptedDraws(script, () => spilledColumnBeside(text, rows));
        assert.deepEqual(spilled(formula), { ...spilled(same), draws: 1 }, formula);
      }),
    );
  });

  it("lets an INDEX range end beside it answer as the range it names", () => {
    ["=ROW(A1:INDEX(A1:A3,2))+ISERROR(SUM(IFERROR(TODAY(),A1):A2))", "=ROW(A1:A2)+ISERROR(SUM(IFERROR(TODAY(),A1):A2))"].forEach((formula) =>
      assert.deepEqual(spilledColumnBeside(formula, rows), [2, 3], formula),
    );
  });
});

describe("a catcher beside `:` left to its own reading, as on main", () => {
  it("leaves a catcher whose removal would let another reference call be read out of its turn", () => {
    const rows = [[1], [2], [3]];
    [
      ["=XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0),0,1)+ISERROR(SUM(IFERROR(RAND(),A1):A2))+RAND()", 2.8, 2],
      ["=XLOOKUP(1,A1:A2,A1:A2,A1:INDEX(A1:A2,INT(RAND()*2)+1),0,1)+ISERROR(SUM(IFERROR(RAND(),A1):A2))+RAND()", 2.8, 2],
      ["=RAND()+SUM(A1:INDEX(A1:A3,INT(RAND()*3)+1))+ISERROR(SUM(IFERROR(TODAY(),A1):A2))", 7.3, 2],
    ].forEach(([formula = "", answer, draws]) =>
      assert.deepEqual(
        withScriptedDraws([0.3, 0.8, 0.1], () => valueBelow(rows, String(formula))),
        { answer, draws },
        String(formula),
      ),
    );
  });

  it("leaves a catcher lifted over a table to its own reading, answering as on main", () => {
    [
      ["=SUM(IFERROR(SEQUENCE(2)*RANDBETWEEN(1,1)/0,A2):A3)", "#VALUE!"],
      ["=SUM(IFNA(SEQUENCE(1)*RANDBETWEEN(1,1)/0,A1:A2):A3)", "#VALUE!"],
      ["=SUM(A3:IFNA(SEQUENCE(1)*RANDBETWEEN(1,1)/0,A1:A2))", "#VALUE!"],
      ["=SUM(IFERROR(SEQUENCE(1)*RANDBETWEEN(1,1)/0,A1):A3)", "#VALUE!"],
      ["=SUM(IFNA(SEQUENCE(1)*RANDBETWEEN(1,1)/0,A1):A3)", "#DIV/0!"],
    ].forEach(([formula = "", answer]) => assert.equal(drawsWhile(formula).answer, answer, formula));
  });

  it("leaves a catcher spaced from its bracket, which is no call", () => {
    const rows = [[1], [2], [3]];
    [
      ["=SUM(A1:IFERROR (RAND()/0,A2))", "#NAME?"],
      ["=SUM(A1:IFERROR (RAND(),A2))", "#NAME?"],
      ["=SUM(A1:IFNA (RAND()*NA(),A2))", "#N/A"],
      ["=SUM(A1:IFNA (RAND(),A2))", "#NAME?"],
    ].forEach(([formula = "", answer]) =>
      assert.deepEqual(
        withScriptedDraws([0.3], () => shown(valueBelow(rows, formula))),
        { answer, draws: 1 },
        formula,
      ),
    );
  });

  it("leaves a fallback of several cells to the call's own reading, its spill kept and its draw taken once", () => {
    const rows = [["=NA()"], [2], [3]];
    ["=ISNA(IFERROR(RANDBETWEEN(1,1)/0,A1:A2):A3)", "=ISNA(A3:IFNA(RANDBETWEEN(1,1)*NA(),A1:A2))"].forEach((formula) =>
      assert.deepEqual(
        drawsDuring(() => spilledColumnBeside(formula, rows)),
        { draws: 1, answer: [true, false] },
        formula,
      ),
    );
  });
});

describe("a catcher beside `:` whose first argument folds a draw by REDUCE into one value", () => {
  it("reads a fold failing to one error as the direct draw failing so, the catcher passing its fallback", () => {
    const rows = [[1], [2], [3]];
    const withRows = (formula: string): { answer: CellValue; draws: number } => withScriptedDraws([0.3], () => shown(valueBelow(rows, formula)));
    assert.deepEqual(withRows("=SUM(IFERROR(REDUCE(2,{1},RANDBETWEEN),A2):A3)"), withRows("=SUM(IFERROR(RANDBETWEEN(2,1),A2):A3)"));
    assert.equal(withRows("=SUM(IFERROR(REDUCE(2,{1},RANDBETWEEN),A2):A3)").answer, 5);
  });

  it("reads a draw folded by REDUCE into one value as the direct draw, from one calculation, as LET binding it where it answers a value", () => {
    [
      ["=SUM(IFERROR(REDUCE(1,{1},RANDBETWEEN)/0,A2):A3)", "=LET(d,REDUCE(1,{1},RANDBETWEEN),SUM(IFERROR(d/0,A2):A3))"],
      ["=SUM(IFERROR(REDUCE(1,1,RANDBETWEEN)/0,A2):A3)", "=LET(d,REDUCE(1,1,RANDBETWEEN),SUM(IFERROR(d/0,A2):A3))"],
      ["=SUM(A2:IFERROR(REDUCE(1,{1},RANDBETWEEN)/0,A3))", "=LET(d,REDUCE(1,{1},RANDBETWEEN),SUM(A2:IFERROR(d/0,A3)))"],
      ["=ROWS(IFERROR(REDUCE(1,{1;1;1},RANDBETWEEN)/0,A2):A3)", "=LET(d,REDUCE(1,{1;1;1},RANDBETWEEN),ROWS(IFERROR(d/0,A2):A3))"],
      ["=SUM(IFNA(REDUCE(1,{1},RANDBETWEEN)/0,A2):A3)", "=LET(d,REDUCE(1,{1},RANDBETWEEN),SUM(IFNA(d/0,A2):A3))"],
    ].forEach(([folded = "", bound = ""]) => assert.deepEqual(drawsWhile(folded), drawsWhile(bound), folded));
    assert.deepEqual(drawsWhile("=SUM(IFERROR(REDUCE(1,{1},RANDBETWEEN)/0,A2):A3)"), { draws: 1, answer: 0 });
  });

  it("leaves a fold beside another draw, a fold through a LAMBDA and a fold not caught to their own reading", () => {
    [
      ["=SUM(IFERROR(REDUCE(1,{1},RANDBETWEEN)/0+RAND(),A2):A3)", "#VALUE!"],
      ["=SUM(IFERROR(REDUCE(1,{1},LAMBDA(a,b,RANDBETWEEN(a,b)))/0,A2):A3)", "#VALUE!"],
      ["=SUM(IFERROR(REDUCE(1,{1},RANDBETWEEN),A2):A3)", "#VALUE!"],
      ["=SUM(IFERROR(REDUCE(1,{1},RANDBETWEEN)/0,A1:A2):A3)", "#VALUE!"],
    ].forEach(([formula = "", answer]) => assert.equal(drawsWhile(formula).answer, answer, formula));
  });
});
