// A choosing call decided by a table that a call operand answers (`IF(RANDARRAY(1,A2)<0.2,1,2)`) is taken element by
// element over its operands after the decision: the operands the decision calculated are taken there, not calculated
// again, so a draw is drawn once (#279).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";
import type { CellArray, CellValue } from "../../src/engine/types.ts";

const FIRST: CellArray = [[0.1, 0.9]];
const SECOND: CellArray = [[0.9, 0.1]];
const UNEVEN: CellArray = [[0.8, 0.7]];
const PINNED_SQUARE = { answer: [[4]], draws: 2 };

/** Everything `formula` below A1:A4 holding 1 to 4 spills, RANDARRAY answering `tables` in turn, and how many it answered. */
function drawnBelow(formula: string, tables: readonly CellArray[]): { answer: CellValue[][]; draws: number } {
  const randArray = functionRegistry.get("RANDARRAY");
  assert.ok(randArray);
  const queue = [...tables];
  const drawn = { count: 0 };
  const scripted: FunctionDefinition = { ...randArray, handler: () => ((drawn.count += 1), queue.shift() ?? 0) };
  functionRegistry.register(scripted);
  try {
    const data = [[{ v: 1 }], [{ v: 2 }], [{ v: 3 }], [{ v: 4 }], [{ v: formula }]];
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
    const rows = sheet?.data.slice(data.length - 1) ?? [];
    return { answer: rows.map((row) => row.filter((cell) => cell !== null && cell !== "")), draws: drawn.count };
  } finally {
    functionRegistry.register(randArray);
  }
}

const once = (answer: CellValue[][]): { answer: CellValue[][]; draws: number } => ({ answer, draws: 1 });

describe("a choice decided by a table a call operand answers takes that operand once", () => {
  it("AGGREGATE's k answers from the first table", () => {
    const k = "IF(RANDARRAY(1,A2)<0.2,1,2)";
    assert.deepEqual(drawnBelow(`=AGGREGATE(14,4,A1:A4,${k})`, [FIRST, SECOND]), once([[4, 3]]));
    assert.deepEqual(drawnBelow(`=AGGREGATE(14,6,A1:A4,${k})`, [SECOND, FIRST]), once([[3, 4]]));
  });

  it("a later IFS or SWITCH condition the decision reaches is drawn once", () => {
    assert.deepEqual(drawnBelow("=SUM(IFS(FALSE,1,RANDARRAY(1,2)<0.2,1,TRUE,2))", [FIRST, SECOND]), once([[3]]));
    assert.deepEqual(drawnBelow("=SUM(SWITCH(1,2,3,RANDARRAY(1,2)<0.2,1,2))", [FIRST, SECOND]), once([[4]]));
  });

  it("two choices written alike draw once each", () => {
    const k = "IF(RANDARRAY(1,A2)<0.2,1,2)";
    assert.deepEqual(drawnBelow(`=SUM(${k},${k})`, [FIRST, SECOND]), { answer: [[6]], draws: 2 });
  });

  it("the same operand written outside the choice draws its own", () => {
    const formula = "=SUM(IF(RANDARRAY(1,A2)<0.2,1,2))+SUM(RANDARRAY(1,A2))";
    assert.deepEqual(drawnBelow(formula, [FIRST, SECOND]), { answer: [[4]], draws: 2 });
  });

  it("a decision one value settles keeps nothing for the operand written again", () => {
    const formula = "=SUM(IF(INDEX(RANDARRAY(1,A2),1,1)<0.2,1,2))+SUM(RANDARRAY(1,A2))";
    assert.deepEqual(drawnBelow(formula, [FIRST, SECOND]), { answer: [[2]], draws: 2 });
  });

  // The second draw left is the one-cell call's scalar fallback calculating its operands again (#228).
  it("a one-cell table the decision calculated is handed on too, leaving only the scalar fallback's draw", () => {
    const cells: CellArray[] = [[[0.1]], [[0.9]], [[0.1]]];
    ["SUM", "MAX", "COUNTA", "AND", "ROWS"].forEach((reader) => {
      assert.equal(drawnBelow(`=${reader}(IF(RANDARRAY(1,1)<0.2,1,2))`, cells).draws, 2, reader);
    });
    ["IFS(RANDARRAY(1,1)<0.2,1,TRUE,2)", "SWITCH(RANDARRAY(1,1)<0.2,TRUE,1,2)", "IFERROR(RANDARRAY(1,1)<0.2,1)", "CHOOSE((RANDARRAY(1,1)<0.2)+1,1,2)"].forEach(
      (choice) => assert.equal(drawnBelow(`=SUM(${choice})`, cells).draws, 2, choice),
    );
  });

  it("a deciding argument that is one call answering a one-cell table is drawn once", () => {
    assert.deepEqual(drawnBelow("=SUM(IF(RANDARRAY(1,1),1,2))", [[[0.1]], [[0]]]), once([[1]]));
  });
});

describe("AND, OR and XOR read a choice's decided table once", () => {
  const choice = "IF(RANDARRAY(1,A2)<0.2,1,0)";
  const LOW: CellArray = [[0.1, 0.1]];
  const HIGH: CellArray = [[0.9, 0.9]];
  const MIXED: CellArray = [[0.1, 0.9]];

  it("answers from the first table", () => {
    assert.deepEqual(drawnBelow(`=AND(${choice})`, [LOW, HIGH]), once([[true]]));
    assert.deepEqual(drawnBelow(`=OR(${choice})`, [HIGH, LOW]), once([[false]]));
    assert.deepEqual(drawnBelow(`=XOR(${choice})`, [MIXED, LOW]), once([[true]]));
  });

  it("two arguments written alike draw once each", () => {
    assert.deepEqual(drawnBelow(`=XOR(${choice},${choice})`, [MIXED, LOW]), { answer: [[true]], draws: 2 });
  });
});

describe("COUNTA reads a choice's decided table once", () => {
  const choice = "IF(RANDARRAY(1,A2)<0.2,1,#N/A)";

  it("counts the table beside other arguments from one draw", () => {
    assert.deepEqual(drawnBelow(`=COUNTA(A1:A4,${choice},1)`, [FIRST, SECOND]), once([[7]]));
  });

  it("two arguments written alike draw once each", () => {
    assert.deepEqual(drawnBelow(`=COUNTA(${choice},${choice})`, [FIRST, SECOND]), { answer: [[4]], draws: 2 });
  });
});

describe("COUNTBLANK reads a choice's decided table once", () => {
  it("counts the empty text the first table chose, from one draw", () => {
    const choice = 'IF(RANDARRAY(1,A2)<0.2,"",1)';
    assert.deepEqual(drawnBelow(`=COUNTBLANK(${choice})`, [[[0.1, 0.9]], [[0.1, 0.1]]]), once([[1]]));
    assert.deepEqual(drawnBelow(`=COUNTBLANK(${choice})`, [[[0.1, 0.1]], [[0.9, 0.9]]]), once([[2]]));
  });
});

describe("a decision's operands are taken only by their own occurrence", () => {
  const drawn = "RANDARRAY(1,A2)";

  it("an operand another cell calculates while the decision reads it is not the choice's", () => {
    const choice = "=SUM(IF(SEQUENCE(1,2,%)>0,SEQUENCE(1,2,ROW()),0))";
    const sheets = (other: string) => [
      { name: "S", data: [[{ v: choice.replace("%", other) }], [{ v: "=SUM(SEQUENCE(1,2,ROW())+0)" }]] },
      { name: "T", data: [[{ v: 1 }], [{ v: "=SUM(SEQUENCE(1,2,ROW())+0)" }]] },
    ];
    ["A2", "T!A2"].forEach((other) => assert.deepEqual(new SpreadsheetEngine().calculateWorkbook(sheets(other))[0]?.data[0], [3], other));
  });

  it("an operand written again elsewhere in the choice draws its own", () => {
    assert.deepEqual(drawnBelow(`=SUM(IF(SORT(${drawn}+0)>0,${drawn},0))`, [FIRST, UNEVEN]), { answer: [[1.5]], draws: 2 });
    assert.deepEqual(drawnBelow(`=SUM(IFS(FALSE,${drawn},${drawn}<0.2,1,TRUE,2))`, [FIRST, UNEVEN]), { answer: [[3]], draws: 2 });
  });

  it("an argument's place is the one the choice is evaluated with, however its text is bracketed", () => {
    const repeated = `=SUM(IFS(FALSE,[1,0,2],${drawn}<0.2,1,${drawn}<0.2,2,TRUE,3))`;
    assert.deepEqual(drawnBelow(repeated, [FIRST, UNEVEN]), PINNED_SQUARE);
  });

  it("a deciding argument that is the call itself, bare or in brackets, is drawn once", () => {
    [drawn, `(${drawn})`, ` ( (${drawn}) ) `].forEach((whole) =>
      assert.deepEqual(drawnBelow(`=SUM(IFERROR(${whole},0))`, [FIRST, SECOND]), once([[1]]), whole),
    );
  });

  it("a choice rewritten before it is taken element by element keeps what its decision calculated, as LET does (#985)", () => {
    const choice = `IF(${drawn}<0.2,INDEX(A1:A4,A1),2)`;
    const bound = drawnBelow(`=LET(b,${choice},AGGREGATE(14,4,A1:A4,b))`, [FIRST, UNEVEN]);
    assert.equal(bound.draws, 1);
    assert.deepEqual(drawnBelow(`=AGGREGATE(14,4,A1:A4,${choice})`, [FIRST, UNEVEN]), bound);
  });

  it("a choice answering INDEX of a written reference at a written position is held, its decider drawn once as LET binds it", () => {
    const held = `AGGREGATE(14,4,A1:A4,IF(t,INDEX(A1:A4,1),2))`;
    assert.deepEqual(drawnBelow(`=${held.replace("t", `${drawn}<0.2`)}`, [FIRST, UNEVEN]), once([[4, 3]]));
    assert.deepEqual(drawnBelow(`=LET(t,${drawn}<0.2,${held})`, [FIRST, UNEVEN]), once([[4, 3]]));
  });
});

describe("a choice a choosing call chooses is read once by the list readers following it", () => {
  const inner = "IF(RANDARRAY(1,A2)<0.2,1,2)";
  const LOW: CellArray = [[0.1, 0.1]];
  const HIGH: CellArray = [[0.9, 0.9]];
  const OUTERS = [
    `IF(TRUE,${inner},0)`,
    `IF(FALSE,0,${inner})`,
    `IF(A1>0,${inner},${inner})`,
    `CHOOSE(2,0,${inner})`,
    `IFS(FALSE,0,TRUE,${inner})`,
    `SWITCH(2,1,0,2,${inner})`,
    `SWITCH(9,1,0,${inner})`,
    `IF(TRUE,CHOOSE(1,${inner},0))`,
    ` ( if(true, ( ${inner} ) ) ) `,
  ];

  it("answers from the first table, from one draw", () => {
    OUTERS.forEach((outer) => {
      assert.deepEqual(drawnBelow(`=SUM(${outer})`, [LOW, HIGH]), once([[2]]), outer);
      assert.deepEqual(drawnBelow(`=AVERAGE(${outer})`, [HIGH, LOW]), once([[2]]), outer);
      assert.deepEqual(drawnBelow(`=MAX(${outer},0)`, [LOW, HIGH]), once([[1]]), outer);
    });
  });

  it("XOR answers from the first table, from one draw", () => {
    const zeroOrOne = "IF(RANDARRAY(1,A2)<0.2,1,0)";
    const MIXED: CellArray = [[0.1, 0.9]];
    [`IF(TRUE,${zeroOrOne},0)`, `CHOOSE(2,0,${zeroOrOne})`].forEach((outer) => {
      assert.deepEqual(drawnBelow(`=XOR(${outer})`, [MIXED, HIGH]), once([[true]]), outer);
      assert.deepEqual(drawnBelow(`=XOR(${outer})`, [HIGH, MIXED]), once([[false]]), outer);
    });
  });

  it("each occurrence draws its own", () => {
    const outer = `IF(TRUE,${inner},0)`;
    assert.deepEqual(drawnBelow(`=SUM(${outer},${outer})`, [LOW, HIGH]), { answer: [[6]], draws: 2 });
    assert.deepEqual(drawnBelow(`=SUM(${outer})+SUM(RANDARRAY(1,A2))`, [LOW, HIGH]), { answer: [[3.8]], draws: 2 });
  });

  it("a choice the reader does not follow to its chosen argument draws once, the reference choice as LET does", () => {
    assert.deepEqual(drawnBelow(`=SUM(IF(TRUE,${inner},0)+0)`, [LOW, HIGH]), once([[2]]));
    const referenceChoice = "IF(RANDARRAY(1,A2)<0.2,A1,A2:A3)";
    const bound = drawnBelow(`=LET(b,IF(TRUE,${referenceChoice},0),SINGLE(b))`, [LOW, HIGH]);
    assert.equal(bound.draws, 1);
    assert.deepEqual(drawnBelow(`=SINGLE(IF(TRUE,${referenceChoice},0))`, [LOW, HIGH]), bound);
  });
});

const DECIDERS = [
  "RANDARRAY(1,A2)<0.2",
  "1/(RANDARRAY(1,A2)<0.2)",
  "RANDARRAY(1,A2)<#N/A",
  "RANDARRAY(1,2,0,1)<0.2",
  "RANDARRAY(1,A2)",
  " ( (RANDARRAY(1,A2)) ) ",
];
const CHOOSERS: readonly ((decider: string, x: string, y: string) => string)[] = [
  (d, x, y) => `IF(${d},${x},${y})`,
  (d, x) => `IFERROR(${d},${x})`,
  (d, x) => `IFNA(${d},${x})`,
  (d, x, y) => `IFS(${d},${x},TRUE,${y})`,
  (d, x, y) => `CHOOSE((${d})+1,${x},${y})`,
  (d, x, y) => `SWITCH(${d},TRUE,${x},${y})`,
];
const BRANCHES: readonly (readonly [string, string])[] = [
  ["1", "2"],
  ["A1", "A2:A3"],
  ['"t"', "TRUE"],
  ["#N/A", "{1,2}"],
];
const READERS = [
  "=AGGREGATE(14,4,A1:A4,_)",
  "=AGGREGATE(9,6,_)",
  "=SUM(_)",
  "=COUNT(_)",
  "=ISREF(_)",
  "=ROWS(_)",
  "=AREAS(_)",
  "=AND(_)",
  "=OR(_)",
  "=XOR(_)",
  "=COUNTA(_)",
  "=SUBTOTAL(3,_)",
  "=SUBTOTAL(103,_)",
  "=ROW(_)",
  "=COLUMN(_)",
  "=COUNTBLANK(_)",
  "=COUNTBLANK( _ )",
  "=SINGLE(_)",
  "=@_",
  "=_",
];

describe("a choice decided by a table a call operand answers answers from its first draw, whatever reads it", () => {
  it("answers as a RANDARRAY answering the first table every time, from one draw", () => {
    DECIDERS.forEach((decider) =>
      CHOOSERS.forEach((choose) =>
        BRANCHES.forEach(([x, y]) =>
          READERS.forEach((reader) => {
            const formula = reader.replace("_", choose(decider, x, y));
            const scripted = drawnBelow(formula, [FIRST, SECOND]);
            assert.deepEqual(scripted, once(drawnBelow(formula, [FIRST, FIRST, FIRST]).answer), formula);
          }),
        ),
      ),
    );
  });
});

describe("a one-cell table a decision hands on answers as the call calculated afresh", () => {
  const CHOICES = ["IF(_<2,{1,2},A3)", "IFS(_<2,{1,2},TRUE,A3)", "IFERROR(1/(_<2),{1,2})", "IFNA(_*1,{1,2})", "CHOOSE((_<2)+1,{1,2},A3)"];
  const constantOf: readonly [string, string][] = [
    ["TRANSPOSE({0})", "{0}"],
    ["SEQUENCE(1)", "{1}"],
    ["SEQUENCE(1,1,5)", "{5}"],
    ["FILTER(A1:A4,A1:A4=2)", "{2}"],
  ];
  it("answers as its written one-cell constant, under every chooser and reader", () => {
    constantOf.forEach(([call, constant]) =>
      CHOICES.forEach((choice) =>
        ["=SUM(%)", "=MAX(%)", "=COUNTA(%)", "=AGGREGATE(9,4,%)", "=%"].forEach((reader) => {
          const written = (operand: string): string => reader.replace("%", choice.replace("_", operand));
          assert.deepEqual(drawnBelow(written(call), []), drawnBelow(written(constant), []), written(call));
        }),
      ),
    );
  });

  // Lifted over its argument where a one-cell table's shape is kept, such a call answers one cell; read whole, more.
  it("a one-cell table of a call with an array or reference argument is calculated afresh, as on main", () => {
    assert.deepEqual(drawnBelow("=SUM(IFERROR(SEQUENCE({2}),0))", []).answer, [[3]]);
    assert.deepEqual(drawnBelow("=SUM(IF(SEQUENCE({2})>0,1,2))", []).answer, [[2]]);
    assert.deepEqual(drawnBelow("=SUM(IF(SEQUENCE(A2)>0,1,2))", []).answer, [[2]]);
    assert.deepEqual(drawnBelow("=SUM(IFERROR(INDEX(A1:A2,{0}),0))", []).answer, [[3]]);
  });
});

// Readers of one whole argument, each with `_` for it.
const WHOLE_READERS = [
  "=SINGLE(_)",
  "=@_",
  "=ROWS(_)",
  "=COLUMNS(_)",
  "=AREAS(_)",
  "=TRIMRANGE(_)",
  "=COUNTA(_)",
  "=COUNTA(1,_)",
  "=COUNTBLANK(_)",
  "=ISREF(_)",
  "=SHEET(_)",
  '=CELL("row",_)',
  "=AGGREGATE(14,4,A1:A4,_)",
  "=AGGREGATE(15,4,A1:A4,_)",
  "=AGGREGATE(16,4,A1:A4,_)",
  "=AGGREGATE(17,4,A1:A4,_)",
  "=AGGREGATE(18,4,A1:A4,_)",
  "=AGGREGATE(19,4,A1:A4,_)",
  "=SUBTOTAL(3,_)",
  "=ISFORMULA(_)",
  "=FORMULATEXT(_)",
  "=SHEETS(_)",
  "=PHONETIC(_)",
  "=GETPIVOTDATA(_,A1)",
  '=GETPIVOTDATA("x",_)',
  "=ROW(_)",
  "=COLUMN(_)",
];
// Choices whose decision may hand its tables on, each answering values.
const HANDING_CHOICES = ["IF(RANDARRAY(1,A2)<0.2,1,2)", 'IFS(RANDARRAY(1,A2)<0.2,"a",TRUE,"b")', "IFERROR(1/(RANDARRAY(1,A2)<0.2),A3)"];
// IF and CHOOSE that a written literal decides to choose `_`, the last two nested.
const LITERAL_CHOICES = [
  "IF(TRUE,_,0)",
  "if(1,_)",
  "IF(0.5,_,0)",
  "CHOOSE(2,0,_)",
  "(IF(TRUE,_,0))",
  "IF(TRUE,IF(FALSE,0,_),0)",
  "CHOOSE(1,IF(0,1,_))",
  "IF(TRUE,(_),0)",
  "CHOOSE(1,((_)))",
];
const DRAW_SCRIPT: readonly CellArray[] = [[[0.1, 0.1]], [[0.9, 0.9]], [[0.1, 0.9]]];

describe("a whole-argument reader reads a choice literals decide as the choice it chooses", () => {
  it("answers and draws as with the chosen choice written alone", () => {
    WHOLE_READERS.forEach((reader) =>
      HANDING_CHOICES.forEach((choice) => {
        const alone = drawnBelow(reader.replace("_", choice), DRAW_SCRIPT);
        LITERAL_CHOICES.forEach((outer) => {
          const formula = reader.replace("_", outer.replace("_", choice));
          assert.deepEqual(drawnBelow(formula, DRAW_SCRIPT), alone, formula);
        });
      }),
    );
  });

  it("reads a choice anything but literals decides as before", () => {
    const choice = HANDING_CHOICES[0] ?? "";
    ["IFS(FALSE,0,TRUE,_)", 'IF("TRUE",_,0)', "IF(-1,_,0)", "SWITCH(1,1,_,0)"].forEach((outer) => {
      const formula = `=SINGLE(${outer.replace("_", choice)})`;
      assert.deepEqual(drawnBelow(formula, DRAW_SCRIPT), { answer: [[2]], draws: 2 }, formula);
    });
    assert.deepEqual(drawnBelow(`=SINGLE(IF(SUM(RANDARRAY(1,A2))<1,${choice},0))`, DRAW_SCRIPT), { answer: [[0]], draws: 3 });
    assert.deepEqual(drawnBelow(`=SINGLE(IF (TRUE,${choice},0))`, DRAW_SCRIPT), { answer: [["#NAME?"]], draws: 2 });
    assert.deepEqual(drawnBelow(`=AGGREGATE(1,4,A1,IF(TRUE,${choice},0))`, DRAW_SCRIPT), { answer: [[4 / 3]], draws: 3 });
    assert.deepEqual(drawnBelow(`=AGGREGATE(3,4,IF(TRUE,${choice},0))+SUM(RANDARRAY(1,A2))`, DRAW_SCRIPT), { answer: [[3]], draws: 3 });
    assert.deepEqual(drawnBelow(`=ROWS(IF(A1>0,${choice},0))`, DRAW_SCRIPT), { answer: [[1]], draws: 2 });
    assert.deepEqual(drawnBelow(`=AGGREGATE(9,4,A1,IF(TRUE,${choice},0))`, DRAW_SCRIPT), { answer: [[4]], draws: 3 });
  });
});
