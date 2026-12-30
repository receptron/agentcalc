// A catcher lifted over a drawing call inside its first argument draws that call once, as the same call bound by LET
// does (#956); liftDrawHold.ts decides where the lift's draw is held.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, FormulaValue, StoredCellValue } from "../../src/engine/types.ts";
import type { ArrayOperand } from "../../src/engine/arrayExpression.ts";
import { heldLiftDraws, withLiftDrawsHeld, type LiftRead } from "../../src/engine/liftDrawHold.ts";
import { isSpreadsheetErrorValue, spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { internalLiterals } from "../../src/engine/stringLiterals.ts";

// A1 = 1, A2 blank, A3 = 3: the formula is written in A4.
const ROWS: StoredCellValue[][] = [[1], [""], [3]];
const SCRIPT = [0.3, 0.8, 0.5];
const REDUCE_DRAW = "REDUCE(1,{1},LAMBDA(a,b,RANDBETWEEN(a,b)))";

/** The answer's error code, or the answer itself. */
const shown = (answer: CellValue): CellValue => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

const drawn = (formula: string): { answer: CellValue; draws: number } => {
  const { answer, draws } = withScriptedDraws(SCRIPT, () => valueBelow(ROWS, formula));
  return { answer: shown(answer), draws };
};

describe("a catcher lifted over a drawing call inside its first argument", () => {
  it("draws it once where it catches it, as the issue's sheet shows", () => {
    const cases: readonly (readonly [string, unknown])[] = [
      ["=IFERROR(RANDARRAY(1)/0,A1)", 1],
      ["=IFNA(RANDARRAY(1)*NA(),5)", 5],
      ["=SUM(IFERROR(RANDARRAY(1)/0,A1):A3)", "#VALUE!"],
      [`=IFERROR(${REDUCE_DRAW}/0,A1)`, 1],
      [`=SUM(IFERROR(${REDUCE_DRAW}/0,A1):A3)`, "#VALUE!"],
    ];
    cases.forEach(([formula, answer]) => assert.deepEqual(drawn(formula), { answer, draws: 1 }, formula));
  });

  it("draws as the same call bound by LET, caught or not, and answers as it where neither shape nor a range is asked", () =>
    eachCatcher(WRAPS, (wrap, lifted, bound, formula) => {
      assert.equal(lifted.draws, bound.draws, formula);
      if (VALUE_WRAPS.has(wrap)) assert.deepEqual(lifted.answer, bound.answer, formula);
    }));

  it("draws at most the one more reading ROWS takes of its argument than the same call bound by LET, and answers as it", () =>
    eachCatcher(["ROWS(@)"], (_wrap, lifted, bound, formula) => {
      assert.ok(lifted.draws === bound.draws || lifted.draws === bound.draws + 1, formula);
      assert.deepEqual(lifted.answer, bound.answer, formula);
    }));

  it("reads as before a catcher whose argument holding the draw writes a range beside it", () => {
    assert.deepEqual(drawn("=IFERROR(RANDARRAY(1):A3,5)"), { answer: 5, draws: 2 });
    assert.deepEqual(drawn("=IFNA({#N/A}:RANDARRAY(1),RANDBETWEEN(1,9))"), { answer: "#VALUE!", draws: 1 });
    assert.deepEqual(drawn("=IFNA(RANDARRAY(1):A1,0)"), { answer: "#VALUE!", draws: 2 });
    assert.deepEqual(drawn("=IFERROR((RANDARRAY(1)/0):A3,5)"), { answer: 5, draws: 2 });
    assert.deepEqual(drawn("=IFERROR(RANDARRAY(1)/0,(SEQUENCE(1)+0):A3)"), { answer: "#VALUE!", draws: 2 });
  });

  it("draws once beside a range in the other argument or inside a call holding no draw, answering as before", () => {
    assert.deepEqual(drawn("=IFERROR(RANDARRAY(1)/0,{#N/A}:A1)"), { answer: "#VALUE!", draws: 1 });
    assert.deepEqual(drawn("=IFNA(RANDARRAY(1)*NA(),A1:{#N/A})"), { answer: "#VALUE!", draws: 1 });
    assert.deepEqual(drawn("=IFERROR(RANDARRAY(1)/0,SUM(A1:A3))"), { answer: 4, draws: 1 });
    const between = drawn("=IFERROR(RANDARRAY(1)+SUM(A1:A3)+RANDARRAY(1),5)");
    assert.equal(between.draws, 2);
    assert.deepEqual(between, drawn("=LET(h,RANDARRAY(1),k,RANDARRAY(1),IFERROR(h+SUM(A1:A3)+k,5))"));
    assert.deepEqual(drawn("=IFERROR(RANDARRAY(1)/0,SEQUENCE(1,1,SUM(A1:A3)))"), { answer: 4, draws: 1 });
    assert.deepEqual(drawn("=IFERROR(RANDARRAY(1)/0+SUM(A1:A3),5)"), { answer: 5, draws: 1 });
    const afterError = "=IFERROR(RANDARRAY(1)+#N/A/SUM(A1:A3),RANDBETWEEN(1,100))";
    assert.deepEqual(drawn(afterError), drawn("=LET(h,RANDARRAY(1),IFERROR(h+#N/A/SUM(A1:A3),RANDBETWEEN(1,100)))"));
  });

  it("draws once beside an argument binding its own names, which hands a catcher no callback", () => {
    assert.deepEqual(drawn("=IFERROR(RANDARRAY(1)+0,SUM(LET(x,1,x)))"), drawn("=LET(h,RANDARRAY(1),IFERROR(h+0,SUM(LET(x,1,x))))"));
    assert.deepEqual(drawn("=IFNA(RANDARRAY(1)*NA(),SUM(LET(x,1,x)))"), drawn("=LET(h,RANDARRAY(1),IFNA(h*NA(),SUM(LET(x,1,x))))"));
    assert.equal(drawn("=IFERROR(RANDARRAY(1)+0,SUM(LET(x,1,x)))").draws, 1);
  });

  it("reads as before a catcher writing a held call's value as a call", () => {
    assert.deepEqual(callOrder("=IFERROR(RANDARRAY(1) (A1,A3),RAND())", ["RANDARRAY", "RAND"]), ["RANDARRAY", "RANDARRAY"]);
    assert.deepEqual(callOrder("=IFNA({#N/A},RANDARRAY(1) (RAND()))", ["RANDARRAY", "RAND"]), ["RANDARRAY", "RANDARRAY", "RAND"]);
  });

  it("leaves ROWS reading again a catcher whose fallback is no reference", () => {
    assert.deepEqual(drawn("=ROWS(IFERROR(RANDARRAY(1)/0,5))"), { answer: 1, draws: 2 });
    assert.deepEqual(drawn("=ROWS(IFERROR(RANDARRAY(1)/0,A1))"), { answer: 1, draws: 1 });
  });
});

const OPERANDS = ["RANDARRAY(1)", "RANDARRAY(1,1,1,9,TRUE)", REDUCE_DRAW, "SORT(RANDARRAY(1))", "RANDARRAY(0)"];
const FIRSTS = ["X/0", "X*2", "-X", "( X )/0", 'X&""', "X*NA()", "RAND()+X/0", "X>0.5", "X/A2"];
const CATCHERS = ["IFERROR", "IFNA"];
const FALLBACKS = ["A1", "5", "RAND()", "A1:A2", "", "RANDARRAY(1)", "RANDARRAY(1)*2"];
const WRAPS = ["@", "SUM(@:A3)", "SUM(A1:@)", "TYPE(@)", "@+0", "IFERROR(@,9)"];
const VALUE_WRAPS = new Set(["@", "@+0", "IFERROR(@,9)"]);
type Drawn = ReturnType<typeof drawn>;

/** Runs `check` on each IFERROR and IFNA of the grid in each of `wraps`, as lifted over its operand and as the operand bound by LET. */
function eachCatcher(wraps: readonly string[], check: (wrap: string, lifted: Drawn, bound: Drawn, formula: string) => void): void {
  CATCHERS.forEach((catcher) =>
    OPERANDS.forEach((operand) =>
      FIRSTS.forEach((first) =>
        FALLBACKS.forEach((fallback) =>
          wraps.forEach((wrap) => {
            const call = (written: string): string => wrap.replace("@", `${catcher}(${first.replace("X", written)},${fallback})`);
            check(wrap, drawn(`=${call(operand)}`), drawn(`=LET(h,${operand},${call("h")})`), call(operand));
          }),
        ),
      ),
    ),
  );
}

const DRAWS = ["RANDARRAY", "RANDBETWEEN"];

/** The calls of `names` that `formula` makes, by name in the order made, each delegating to the function it stands for. */
function callOrder(formula: string, names: readonly string[] = DRAWS): string[] {
  const originals = names.flatMap((name) => functionRegistry.get(name) ?? []);
  const order: string[] = [];
  originals.forEach((definition) =>
    functionRegistry.register({ ...definition, handler: (args, context) => (order.push(definition.name), definition.handler(args, context)) }),
  );
  try {
    valueBelow(ROWS, formula);
    return order;
  } finally {
    originals.forEach((definition) => functionRegistry.register(definition));
  }
}

/** What `formula` answers in A1 and `=MYADD(1,1)` beside it in B1, MYADD a workbook function answering its call count. */
function besideCounter(formula: string): (CellValue | undefined)[] {
  const calls = { count: 0 };
  const counter: FunctionDefinition = {
    name: "MYADD",
    handler: () => (calls.count += 1),
    minArgs: 2,
    maxArgs: 2,
    description: "",
    examples: [],
    category: "Custom",
  };
  return functionRegistry.withOverlay(new Map([["MYADD", counter]]), () => {
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: formula }, { v: "=MYADD(1,1)" }]] }]);
    return [sheet?.data[0]?.[0], sheet?.data[0]?.[1]];
  });
}

describe("a catcher lifted over several calls", () => {
  it("draws each drawing call once, in written order, as the calls bound by LET in that order", () => {
    const lifted = "=IFERROR(RANDARRAY(1)/0,SEQUENCE(1,1,RANDBETWEEN(1,9))*2)";
    const bound = "=LET(h,RANDARRAY(1),k,SEQUENCE(1,1,RANDBETWEEN(1,9)),IFERROR(h/0,k*2))";
    assert.deepEqual(callOrder(lifted), ["RANDARRAY", "RANDBETWEEN"]);
    assert.deepEqual(callOrder(lifted), callOrder(bound));
    assert.deepEqual(drawn(lifted), drawn(bound));
  });

  it("takes a drawn decision first, as the engine binds one ahead of the call, then the call's draw once", () => {
    const lifted = "=IFERROR(RANDARRAY(1)+IF(RAND()<0.5,A1,A2),5)";
    const bound = "=LET(c,RAND()<0.5,h,RANDARRAY(1),IFERROR(h+IF(c,A1,A2),5))";
    assert.deepEqual(callOrder(lifted, ["RAND", "RANDARRAY"]), ["RAND", "RANDARRAY"]);
    assert.deepEqual(callOrder(bound, ["RAND", "RANDARRAY"]), ["RAND", "RANDARRAY"]);
    assert.deepEqual(drawn(lifted), drawn(bound));
  });

  it("holds a drawing call beside each bracket, comma and operator, as the LET form", () => {
    const operators = ["+", "-", "*", "/", "^", "&", "=", "<", ">"];
    const written = [
      ...operators.flatMap((operator) => [`IFNA(2${operator}X,0)`, `IFNA(X${operator}2,0)`]),
      "IfNa(1/X%,0)",
      "IFNA((X)/2,0)",
      "IFERROR(1/0,X*2)",
      "IFERROR(X,Y*2)",
      "IFERROR(X/0,Y)",
    ];
    written.forEach((form) => {
      const formula = `=${form.replaceAll(/[XY]/g, "RANDARRAY(1)")}`;
      const bound = `=LET(h,RANDARRAY(1),k,RANDARRAY(1),${form.replaceAll("X", "h").replaceAll("Y", "k")})`;
      assert.deepEqual(drawn(formula), form.includes("Y") ? drawn(bound) : drawn(`=LET(h,RANDARRAY(1),${form.replaceAll("X", "h")})`), formula);
    });
  });

  it("holds a drawing call standing after a constant operand, as the LET form", () =>
    assert.deepEqual(drawn("=IFNA({#N/A},RANDARRAY(1)*2)"), drawn("=LET(h,RANDARRAY(1),IFNA({#N/A},h*2))")));

  it("holds an undrawn call beside the draw, reading each once", () => {
    const formula = "=IFERROR(RANDARRAY(1)/0,SEQUENCE(1,1,7))";
    assert.deepEqual(callOrder(formula, ["RANDARRAY", "SEQUENCE"]), ["RANDARRAY", "SEQUENCE"]);
    assert.deepEqual(drawn(formula), { answer: 7, draws: 1 });
  });

  it("adds no draw to what one reading of the operand takes", () => {
    assert.deepEqual(drawn("=IFERROR(SEQUENCE(1,1,RANDARRAY(1)+0)+0,5)"), drawn("=SEQUENCE(1,1,RANDARRAY(1)+0)+0"));
  });

  it("is read as before where a call beside the draw cannot be held, a workbook function, one handed by name, or a chart", () => {
    assert.deepEqual(besideCounter("=IFERROR(RANDARRAY(1)*0+SEQUENCE(1,1,IF(MYADD(1,1)>2,RAND(),7)),5)"), [7, 3]);
    const byName: readonly (readonly [string, readonly CellValue[]])[] = [
      ["REDUCE(1,{1},MYADD)", [2, 3]],
      ["SUM(MAP({1},MYADD))", [5, 1]],
      ["SUM(SCAN(0,{1},MYADD))", [1, 2]],
      ["SUM(MAKEARRAY(1,1,MYADD))", [1, 2]],
    ];
    byName.forEach(([sibling, answers]) => assert.deepEqual(besideCounter(`=IFERROR(${REDUCE_DRAW}*0+${sibling},5)`), answers, sibling));
    const charted = callOrder("=IFERROR(RANDARRAY(1)+SORT(SPARKLINE({1,2})),5)", ["RANDARRAY", "SPARKLINE"]);
    assert.deepEqual(charted, ["RANDARRAY", "SPARKLINE", "RANDARRAY", "SPARKLINE"]);
  });
});

const operandIn = (call: string, text: string, from = 0): ArrayOperand => {
  const start = call.indexOf(text, from);
  return { kind: "call", start, end: start + text.length, text };
};
const readOf = (text: string, place = 0, drew = true, value: FormulaValue = 0.5): LiftRead => ({ text, place, value, drew, handed: false });

/** What `heldLiftDraws` holds for the catcher `call` whose lift read `text`, its only operand, and drew. */
const heldFor = (call: string, text: string, name = "IFERROR"): ReturnType<typeof heldLiftDraws> =>
  heldLiftDraws(name, call, [operandIn(call, text)], [readOf(text)]);

describe("heldLiftDraws holding", () => {
  it("holds a drawing call standing short of a catcher's whole argument", () => {
    const call = "IFERROR(RANDARRAY(1)/0,A1)";
    assert.deepEqual(heldFor(call, "RANDARRAY(1)"), [{ operand: operandIn(call, "RANDARRAY(1)"), value: 0.5 }]);
    assert.equal(heldFor("IFNA(RANDARRAY(1)*NA(),5)", "RANDARRAY(1)", "IFNA").length, 1);
    assert.equal(heldFor(" IFERROR( (RANDARRAY(1)) /0 , A1)", "RANDARRAY(1)").length, 1);
    assert.equal(heldFor(`IFERROR(${REDUCE_DRAW}/0,A1)`, REDUCE_DRAW).length, 1);
    assert.equal(heldFor("IFERROR(1/0,RANDARRAY(1)*2)", "RANDARRAY(1)").length, 1);
  });

  it("holds beside a range in a string, another operand, a call holding no draw (an error literal before it too) or the other argument, and beside a callback", () => {
    assert.equal(heldFor('IFERROR(RANDARRAY(1)&"a:b",A1)', "RANDARRAY(1)").length, 1);
    assert.equal(heldFor(internalLiterals('IFERROR(RANDARRAY(1)&"a"":b",A1)'), "RANDARRAY(1)").length, 1);
    [
      "IFERROR(RANDARRAY(1)/0,A1:A2)",
      "IFNA(RANDARRAY(1)*NA(),{#N/A}:A1)",
      "IFERROR(RANDARRAY(1)/0+SUM(A1:A3),5)",
      'IFERROR(RANDARRAY(1)/0+COUNTIF(A1:A3,">0"),5)',
      "IFERROR(RANDARRAY(1)+#N/A/SUM(A1:A3),5)",
      "IFERROR(RANDARRAY(1)/0,MAP({1},LAMBDA(x,x)))",
    ].forEach((call) => assert.equal(heldFor(call, "RANDARRAY(1)", call.slice(0, call.indexOf("("))).length, 1, call));
    const sequence = "SEQUENCE(1,1,SUM(A1:A3))";
    const call = `IFERROR(RANDARRAY(1)/0,${sequence})`;
    const operands = [operandIn(call, "RANDARRAY(1)"), operandIn(call, sequence)];
    assert.equal(heldLiftDraws("IFERROR", call, operands, [readOf("RANDARRAY(1)"), readOf(sequence, 1, false)]).length, 2);
  });

  it("holds every drawing operand, a whole argument too, once one stands short of its argument", () => {
    const call = "IFERROR(RANDARRAY(1)/0,RANDARRAY(1))";
    const operands = [operandIn(call, "RANDARRAY(1)"), operandIn(call, "RANDARRAY(1)", call.indexOf(","))];
    const held = heldLiftDraws("IFERROR", call, operands, [readOf("RANDARRAY(1)", 0), readOf("RANDARRAY(1)", 1, true, 0.25)]);
    assert.deepEqual(
      held.map(({ operand, value }) => [operand.start, value]),
      [
        [operands[0]?.start, 0.5],
        [operands[1]?.start, 0.25],
      ],
    );
    const holds = ["LET.VALUE(1)", "LET.VALUE(2)"];
    assert.equal(
      withLiftDrawsHeld(call, held, () => holds.shift() ?? ""),
      "IFERROR(LET.VALUE(2)/0,LET.VALUE(1))",
    );
  });

  it("holds the value as the lift read it, an error and a one-cell table included", () => {
    const call = "IFERROR(RANDARRAY(0)/0,A1)";
    const operands = [operandIn(call, "RANDARRAY(0)")];
    [spreadsheetError("#CALC!"), [[0.5]]].forEach((value) =>
      assert.deepEqual(heldLiftDraws("IFERROR", call, operands, [readOf("RANDARRAY(0)", 0, true, value)])[0]?.value, value),
    );
  });
});

describe("heldLiftDraws refusing what it cannot write in place", () => {
  it("refuses a range beside the held value and a held value read as a call or intersected", () => {
    const refused: readonly (readonly [string, string?])[] = [
      ["IFERROR(RANDARRAY(1):A3,5)"],
      ["IFNA({#N/A}:RANDARRAY(1),5)", "IFNA"],
      ["IFERROR(( RANDARRAY(1) ):S!A1,5)"],
      ["IFERROR((RANDARRAY(1)/0):A1,5)"],
      ["IFERROR(RANDARRAY(1)/0+INDEX(A1:A3,1):A3,5)"],
      ["IFERROR(RANDARRAY(1)/0+(A1:A3),5)"],
      ["IFERROR(SUM(A1:A3,RANDARRAY(1)/0),5)"],
      ["IFERROR(RANDARRAY(1) (A1,A3),5)"],
      ["IFERROR(1/0,RANDARRAY(1) (5))"],
      ["IFERROR(A1 RANDARRAY(1)/0,5)"],
    ];
    refused.forEach(([call, name]) => assert.deepEqual(heldFor(call, "RANDARRAY(1)", name), [], call));
  });

  it("refuses where the call short of its argument draws nothing", () => {
    const call = "IFERROR(SEQUENCE(1)/0,RANDARRAY(1))";
    const operands = [operandIn(call, "SEQUENCE(1)"), operandIn(call, "RANDARRAY(1)")];
    assert.deepEqual(heldLiftDraws("IFERROR", call, operands, [readOf("SEQUENCE(1)", 0, false), readOf("RANDARRAY(1)", 1)]), []);
  });
});

describe("heldLiftDraws refusing", () => {
  it("refuses every other catcher shape", () => {
    const refused: readonly (readonly [string, string, string?])[] = [
      ["IFERROR(RANDARRAY(1),A1)", "RANDARRAY(1)"],
      ["IFERROR((RANDARRAY(1)),A1)", "RANDARRAY(1)"],
      ["IFERROR(1/0,RANDARRAY(1))", "RANDARRAY(1)"],
      ["IFERROR(OFFSET(A1,RANDBETWEEN(0,1),0)+0,A1)", "OFFSET(A1,RANDBETWEEN(0,1),0)"],
      ["IFERROR(INDEX(A1:A3,RANDBETWEEN(1,3))/0,A1)", "INDEX(A1:A3,RANDBETWEEN(1,3))"],
      ["IFERROR(LET(n,1,RANDARRAY(n))/0,A1)", "LET(n,1,RANDARRAY(n))"],
      ["IFERROR(SPARKLINE(RANDARRAY(1))/0,A1)", "SPARKLINE(RANDARRAY(1))"],
      ["IFERROR(DSUM(A1:A3,1,RANDARRAY(1))/0,A1)", "DSUM(A1:A3,1,RANDARRAY(1))"],
      ["IFERROR(RANDARRAY(1)/0)", "RANDARRAY(1)"],
      ["IFERROR(RANDARRAY(1)/0,A1,A2)", "RANDARRAY(1)"],
      ["IFERROR(RANDARRAY(1)/0,A1", "RANDARRAY(1)"],
      ["", "RANDARRAY(1)"],
    ];
    refused.forEach(([call, text, name]) => assert.deepEqual(heldFor(call, text, name), [], call));
  });

  it("refuses where a single field of an otherwise held pair of reads is refused", () => {
    const call = "IFERROR(RANDARRAY(1)/SEQUENCE(1),A1)";
    const operands = [operandIn(call, "RANDARRAY(1)"), operandIn(call, "SEQUENCE(1)")];
    const drawnRead = readOf("RANDARRAY(1)");
    const undrawn = readOf("SEQUENCE(1)", 1, false);
    assert.equal(heldLiftDraws("IFERROR", call, operands, [drawnRead, undrawn]).length, 2);
    const refusedReads: readonly (readonly LiftRead[])[] = [
      [],
      [drawnRead],
      [{ ...drawnRead, drew: false }, undrawn],
      [drawnRead, { ...undrawn, handed: true }],
      [{ ...drawnRead, handed: true }, undrawn],
      [{ ...drawnRead, text: "RANDARRAY(2)" }, undrawn],
      [{ ...drawnRead, place: 1 }, undrawn],
      [{ ...drawnRead, place: 2 }, undrawn],
    ];
    refusedReads.forEach((reads) => assert.deepEqual(heldLiftDraws("IFERROR", call, operands, reads), [], JSON.stringify(reads)));
    const asRange: ArrayOperand = { ...operandIn(call, "RANDARRAY(1)"), kind: "range" };
    assert.deepEqual(heldLiftDraws("IFERROR", call, [asRange, operands[1] ?? asRange], [drawnRead, undrawn]), []);
  });

  it("refuses a drawing read beside an operand it cannot hold, and holds a value LET already holds", () => {
    const offset = "OFFSET(A1,RANDBETWEEN(0,1),0)";
    const call = `IFERROR(RANDARRAY(1)/${offset},A1)`;
    const operands = [operandIn(call, "RANDARRAY(1)"), operandIn(call, offset)];
    assert.deepEqual(heldLiftDraws("IFERROR", call, operands, [readOf("RANDARRAY(1)"), readOf(offset, 1, false)]), []);
    const byName = "REDUCE(1,{1},MYADD)";
    const named = `IFERROR(RANDARRAY(1)*0+${byName},5)`;
    const namedOperands = [operandIn(named, "RANDARRAY(1)"), operandIn(named, byName)];
    assert.deepEqual(heldLiftDraws("IFERROR", named, namedOperands, [readOf("RANDARRAY(1)"), readOf(byName, 1, false)]), []);
    const heldValue = "IFERROR(LET.VALUE(3)/0,RANDARRAY(1)*2)";
    const heldOperands = [operandIn(heldValue, "LET.VALUE(3)"), operandIn(heldValue, "RANDARRAY(1)")];
    assert.equal(heldLiftDraws("IFERROR", heldValue, heldOperands, [readOf("LET.VALUE(3)", 0, false), readOf("RANDARRAY(1)", 1)]).length, 2);
  });
});
