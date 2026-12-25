// A choice that hands a draw to a helper by name (`IF(REDUCE(1,{100},RANDBETWEEN)>70,…)`) and can answer no reference is
// decided once, where it is read, by INDEX, the concentration functions, the series readers and LET alike (#539): the
// answer is the one the chosen branch written out gives, and a later draw in the cell is the second.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { handedDrawStarts } from "../../src/engine/drawnOperands.ts";
import { answersNoReference } from "../../src/engine/drawnChoiceText.ts";
import { withoutOneValueFolds } from "../../src/engine/oneValueFolds.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { holdsDrawnChoice } from "../../src/engine/functions/chosenArgument.ts";

const STORED = {
  name: "S",
  data: [
    [{ v: 1 }, { v: 4 }],
    [{ v: 2 }, { v: 2 }],
    [{ v: 4 }, { v: 1 }],
  ],
};

/** What `formula` answers alone in the first cell of the formula sheet, so its draws are seeded as any other's there. */
const answer = (formula: string): CellValue => valuesOn([STORED], [formula])[0] ?? null;

/** How many times `name` is called while `formula` is calculated. */
function callsOf(name: string, formula: string): number {
  const definition = functionRegistry.get(name);
  assert.ok(definition);
  const calls: number[] = [];
  functionRegistry.register({ ...definition, handler: (args, context) => (calls.push(1), definition.handler(args, context)) });
  try {
    answer(formula);
  } finally {
    functionRegistry.register(definition);
  }
  return calls.length;
}

const HANDED_DRAW = "REDUCE(1,{100},RANDBETWEEN)";
const [THEN, OTHERWISE] = ["{1;2;4}", "{4;2;2}"];

const READERS = [
  "INDEX(%s,1)",
  "INDEX(ABC.CLASS(%s),1)",
  "INDEX(RLE(%s),1,1)",
  "HHI(%s)",
  "GINI(%s)",
  "THEIL.INDEX(%s)",
  "INDEX(LORENZ(%s),2,2)",
  "INDEX(EMA(%s,0.5),1)",
  "INDEX(LINEST(%s),1,1)",
  "SUM(%s)",
];

// A LET reads its binding once; the later draw is written inside it, where the LET is no operand probed whole.
const LET_READERS = ["INDEX(v,2)", "SUM(v)", "HHI(v)"];

const written = (reader: string, arg: string): string => `=${reader.replace("%s", arg)}&"|"&RAND()`;

describe("a choice handing a draw to a helper by name", () => {
  const firstDraw = Number(answer(`=${HANDED_DRAW}`));
  const [, secondDraw] = String(answer('=RAND()&"|"&RAND()')).split("|");

  [">", "<="].forEach((comparison) => {
    const choice = `IF(${HANDED_DRAW}${comparison}70,${THEN},${OTHERWISE})`;
    const chosen = (comparison === ">" ? firstDraw > 70 : firstDraw <= 70) ? THEN : OTHERWISE;
    it(`is read as the branch one draw chooses, comparing with ${comparison}`, () => {
      READERS.forEach((reader) => {
        const [value] = String(answer(written(reader, chosen))).split("|");
        assert.equal(answer(written(reader, choice)), `${value ?? ""}|${secondDraw ?? ""}`, reader);
      });
    });
  });

  it("is bound by LET once", () => {
    const choice = `IF(${HANDED_DRAW}>70,${THEN},${OTHERWISE})`;
    const chosen = firstDraw > 70 ? THEN : OTHERWISE;
    LET_READERS.forEach((reader) => {
      const bound = (value: string): CellValue => answer(`=LET(v,${value},${reader}&"|"&RAND())`);
      const [value] = String(bound(chosen)).split("|");
      assert.equal(bound(choice), `${value ?? ""}|${secondDraw ?? ""}`, reader);
    });
  });

  it("is decided inside another choice, once", () => {
    const chosen = firstDraw > 70 ? THEN : OTHERWISE;
    const [value] = String(answer(written("INDEX(%s,1)", chosen))).split("|");
    assert.equal(answer(written("INDEX(IF(TRUE,%s,0),1)", `IF(${HANDED_DRAW}>70,${THEN},${OTHERWISE})`)), `${value ?? ""}|${secondDraw ?? ""}`);
  });

  it("leaves an argument read only when needed, and every call before it, to its own reading", () => {
    const choice = `IF(${HANDED_DRAW}>50,1,4)`;
    [`=XLOOKUP(1,{1;2},{7;8},%s)&"|"&RAND()`, `=INDEX(FILTER({7;8},{TRUE;FALSE},%s),1)&"|"&RAND()`].forEach((reader) =>
      assert.equal(answer(reader.replace("%s", choice)), answer(reader.replace("%s", "0")), reader),
    );
    assert.equal(answer(`=SUM(SAMPLE({1;2;3},1),${choice})`), answer(`=LET(s,SAMPLE({1;2;3},1),c,${choice},SUM(s,c))`));
  });

  it("stays a reference when it may choose one, as before", () => {
    const pairs: [string, CellValue][] = [
      [`=ISREF(LET(x,IF(${HANDED_DRAW}>70,S!A1:A3,S!B1:B3),x))`, true],
      [`=ROW(LET(v,IF(${HANDED_DRAW}>50,S!A1,S!B1),v))`, 1],
      [`=COUNTA(LET(v,IF(${HANDED_DRAW}>50,S!C1,S!C2),v))`, 0],
      [`=COUNTA(IFERROR(S!C1,${HANDED_DRAW}))`, 0],
      ["=ISREF(LET(rand,S!A1,rand))", true],
    ];
    pairs.forEach(([formula, expected]) => assert.equal(answer(formula), expected, formula));
  });

  it("leaves a range argument that is no choice read ahead for its error, as before", () => {
    [`=COUNTIF(${HANDED_DRAW}/0,1)`, `=SUMIF(${HANDED_DRAW}/0,1)`, `=MATCH(1,${HANDED_DRAW}/0,0)`].forEach((formula) =>
      assert.equal(answer(formula), "#DIV/0!", formula),
    );
  });

  it("stays a reference when it chooses one", () => {
    assert.equal(answer(`=LET(x,IF(${HANDED_DRAW}>70,S!A1:A3,S!B1:B3),ISREF(x))`), true);
    assert.equal(answer(`=ISREF(IF(${HANDED_DRAW}>70,S!A1:A3,S!B1:B3))`), true);
    assert.equal(answer(`=INDEX(IF(${HANDED_DRAW}>70,S!A1:A3,S!B1:B3),1)`), firstDraw > 70 ? 1 : 4);
  });
});

describe("a call around a choice handing a draw by name", () => {
  it("leaves a call around it that may answer a reference, a blank or an error to its probes, as before", () => {
    const inner = `IF(${HANDED_DRAW}>50,1,4)`;
    const pairs: [string, CellValue][] = [
      [`=LET(x,IF(TRUE,S!A1,${inner}),ISREF(x))`, true],
      [`=LET(x,IF(TRUE,S!A2,${inner}),ROW(x))`, 2],
      [`=COUNTA(IFERROR(S!C1,${inner}))`, 0],
      [`=ISBLANK(IF(TRUE,S!C1,${inner}))`, true],
      [`=COUNTIF(${inner}/0,1)`, "#DIV/0!"],
      [`=MATCH(1,${inner}/0,0)`, "#DIV/0!"],
      [`=COUNTIF(IF(${HANDED_DRAW}>0,1/0,1),1)`, "#DIV/0!"],
      ["=ISBLANK(LET(rand,S!C1,IF(TRUE,rand,0)))", true],
      ["=COUNTIF(LET(rand,1,IF(TRUE,rand,0))/0,1)", "#DIV/0!"],
    ];
    pairs.forEach(([formula, expected]) => assert.equal(answer(formula), expected, formula));
  });

  it("is read in turn, each spelling once, where the call holds another draw or the same choice twice", () => {
    const [, , thirdDraw] = String(answer('=RAND()&"|"&RAND()&"|"&RAND()')).split("|");
    const third = (formula: string): string | undefined => String(answer(`${formula}&"|"&RAND()`)).split("|")[1];
    const choice = `IF(${HANDED_DRAW}>40,{1;2},{5;6})`;
    const fours = choice.replace("{5;6}", "{3;4}");
    [`=SUMIF(${choice},1,${choice})`, `=COUNTIFS(${fours},1,${fours},3)`].forEach((formula) => assert.equal(third(formula), thirdDraw, formula));
    assert.equal(answer(`=SUMIF(${choice},1,${choice})`), answer(`=SUMIF(${choice},1,${choice.replace(">", " >")})`));
    const ranged = `IF(${HANDED_DRAW}>20,{2;1},{1;2})`;
    assert.equal(answer(`=MATCH(1+(RAND()<0.4),${ranged},0)`), answer(`=LET(v,1+(RAND()<0.4),r,${ranged},MATCH(v,r,0))`));
    assert.equal(third(`=MATCH(1+(RAND()<0.4),${ranged},0)`), thirdDraw);
  });

  it("is read once at a range place, for the error it may be and for the call", () => {
    const [, secondDraw] = String(answer('=RAND()&"|"&RAND()')).split("|");
    assert.equal(answer(`=COUNTIF(IF(${HANDED_DRAW}>0,${THEN}/0,${OTHERWISE}),1)&"|"&RAND()`), `0|${secondDraw ?? ""}`);
  });
});

// A draw handed by name and the same draw called (`RANDBETWEEN(1,100)`) make the same first draw, so a choice on either
// reads alike through every reader: one draw where it is read, and a later RAND() the next.
const CALLED_DRAW = "RANDBETWEEN(1,100)";
const PARITY_CHOICES = [
  "IF(%D>%K,{1;2},{2;1})",
  "CHOOSE(1+(%D>%K),{1;2},{3;4})",
  "IFS(%D>%K,{2;1},TRUE,{1;2})",
  "SWITCH(%D>%K,TRUE,{1;2},{3;4})",
  "IF(%D>%K,{1;2},{#DIV/0!;2})",
  "IF(%D<%K,{1;2},{#VALUE!;1})",
  "IF(%D>%K,{1;2},{4;#CALC!})",
  "IF(%D<%K,{1;2},{#SPILL!;#ERROR!})",
];
const PARITY_READERS = [
  ...READERS,
  "SUMIF(%s,1)",
  "COUNTIF(%s,2)",
  "MATCH(1,%s,0)",
  "MATCH(ABS(1),%s,0*RAND())",
  "XMATCH(2,%s)",
  "XLOOKUP(1,%s,{8;9})",
  "XLOOKUP(ABS(1),%s,{8;9})",
  "SUMIF({1;2},1+(RAND()<0.4),%s)",
  "SUM(TAKE(%s,1))",
  "SUM(DROP(%s,1))",
  "SUM(XLOOKUP(1,{1;2},%s))",
  "ROWS(TAKE(%s,1))",
];
const THRESHOLDS = [40, 50];

describe("a choice handing a draw by name, beside the same draw called", () => {
  it("answers as the choice calling it, through every reader", () => {
    PARITY_READERS.forEach((reader) =>
      PARITY_CHOICES.forEach((choice) =>
        THRESHOLDS.forEach((threshold) => {
          const formula = written(reader, choice.replaceAll("%K", String(threshold)));
          assert.equal(answer(formula.replaceAll("%D", HANDED_DRAW)), answer(formula.replaceAll("%D", CALLED_DRAW)), formula);
        }),
      ),
    );
  });
});

// `REDUCE` answers a one-cell array, which an IF broadcasts against an array branch, so a choice mixing a scalar and an
// array branch is set beside the same draw bound once by LET: same shape, one draw. Readers with a draw of their own are
// left out, since the call may make it first (#596).
const MIXED_CHOICES = ["IF(%D>50,{1;2},1)", "IF(%D<50,{1;2},1)", "IF(%D>0,1/0,{3;4})", "IF(%D>40,{1;2},#DIV/0!)"];
const FIRST_DRAW_READERS = PARITY_READERS.filter((reader) => !reader.includes("RAND()"));

describe("a choice mixing a scalar and an array branch, beside the same draw bound by LET", () => {
  it("answers as the bound draw, through every reader it draws first in", () => {
    FIRST_DRAW_READERS.forEach((reader) =>
      MIXED_CHOICES.forEach((choice) => {
        const read = reader.replace("%s", choice);
        const bound = `=LET(d,${HANDED_DRAW},${read.replaceAll("%D", "d")})&"|"&RAND()`;
        assert.equal(answer(`=${read.replaceAll("%D", HANDED_DRAW)}&"|"&RAND()`), answer(bound), read);
      }),
    );
  });
});

// Repeated, beside a callback or another error, and with a function value that is no draw (`RAND` bare in a branch).
// The branch the error leaves may hold the draw beside a chart or Database call, which is not evaluated.
const ERROR_DECIDING_CHOICES = [
  "IF(TRUE,1/0,%D)",
  "IF(%D>0,1/0,1)",
  "IF(TRUE,1/0,IF(%D>0,RAND,NOW))",
  "IF(TRUE,1/0,IF(FALSE,%D,SPARKLINE({1;2})))",
  "IF(TRUE,1/0,IF(FALSE,%D,DSUM({1},1,1)))",
];
const ERROR_DECIDING_FORMULAS = [
  "=SUMIF(%E,1,%E)",
  "=COUNTIFS(%E,1,%E,2)",
  "=SUMIF(%E,1,MAP({1;2},ABS))",
  "=SUMIF(%E,1,NA())",
  "=SUMIF(%E,1,#N/A)",
  '=SUMIF(%E,1)&"|"&RAND()',
  "=COUNTIF(%E,1)",
  "=COUNTBLANK(%E)",
  "=COUNTIFS(ABS(1),1,%E,1,%E,2)",
  "=XMATCH(1,%E,99)",
  "=XLOOKUP(1,%E,S!A1:A3)",
  "=XLOOKUP(1,S!A1:A3,%E)",
  "=HAS(%E,1)",
  "=HASANY(%E,1)",
  "=OFFSET(%E,0,0)",
  "=ANCHORARRAY(%E)",
];

// A choice that decides on an error without drawing keeps it at a range place, called or handed (#597).
describe("a choice deciding on an error before the draw it hands", () => {
  it("answers as the choice holding no draw", () => {
    PARITY_READERS.forEach((reader) => {
      const formula = written(reader, "IF(TRUE,1/0,%D)");
      assert.equal(answer(formula.replace("%D", HANDED_DRAW)), answer(formula.replace("%D", "ABS(1)")), formula);
    });
  });

  ERROR_DECIDING_FORMULAS.forEach((template) =>
    ERROR_DECIDING_CHOICES.forEach((choice) => {
      const formula = template.replaceAll("%E", choice);
      it(`keeps the error where it is repeated, beside a callback or another error: ${formula}`, () =>
        assert.equal(answer(formula.replaceAll("%D", HANDED_DRAW)), answer(formula.replaceAll("%D", "ABS(1)"))));
    }),
  );

  it("calls no chart or Database function in the branch it leaves", () => {
    ["SPARKLINE({1;2})", "DSUM({1},1,1)"].forEach((call) => {
      const formula = `=SUMIF(IF(TRUE,1/0,IF(FALSE,${HANDED_DRAW},${call})),1)`;
      assert.equal(callsOf(call.slice(0, call.indexOf("(")), formula), 0, formula);
    });
  });

  it("keeps it with a bare function value in a branch", () => {
    [
      "=COUNTIF(IF(TRUE,1/0,RAND),1)",
      "=COUNTIF(IF(TRUE,1/0,NOW),1)",
      "=LET(v,IF(TRUE,1/0,RAND),COUNTIF(v,1))",
      "=COUNTIF(IF(TRUE,1/0,IF(FALSE,RAND,SPARKLINE({1;2}))),1)",
      "=COUNTIF(IF(TRUE,1/0,IF(FALSE,NOW,DSUM({1},1,1))),1)",
    ].forEach((formula) => assert.equal(answer(formula), "#DIV/0!", formula));
  });
});

describe("handedDrawStarts", () => {
  const handedAt = (text: string): string[] => [...handedDrawStarts(text)].map((start) => text.slice(start, start + "RAND".length));

  it("finds a drawing function handed whole to a helper that calls it", () => {
    [HANDED_DRAW, "REDUCE(1, {100}, RANDBETWEEN )", "MAP({1},RAND)", "MAP({1},{2},RAND)", "IF(TRUE,SCAN(0,{1},randbetween))"].forEach((text) =>
      assert.equal(handedAt(text).length, 1, text),
    );
    assert.deepEqual(handedAt('IF("x,RAND)",1,REDUCE(1,{9},rand))'), ["rand"]);
  });

  it("finds no draw that is called, a value in a branch, the clock, quoted or another function", () => {
    ["RAND()", "IF(TRUE,1/0,RAND)", "SCAN(0,{1},NOW)", "REDUCE(1,{100},SUM)", 'IF(TRUE,"RAND")', "LET(f,RAND,f())", "S!A1", ""].forEach((text) =>
      assert.equal(handedAt(text).length, 0, text),
    );
  });
});

describe("answersNoReference", () => {
  const isBuiltIn = (name: string): boolean => functionRegistry.isBuiltIn(name);

  it("sees no reference in logicals, built-in calls and functions handed by name", () => {
    [HANDED_DRAW, `IF(${HANDED_DRAW}>70,{1;2},TRUE)`, 'IF(TRUE,"S!A1")', ""].forEach((text) => assert.equal(answersNoReference(text, isBuiltIn), true, text));
  });

  it("sees a reference, a sheet, a defined name, a workbook function, INDIRECT, or a LET or LAMBDA binding names", () => {
    [
      "LET(v,MAP({1},RAND),INDEX(v,1))",
      "IF(TRUE,0,LET(randbetween,0,randbetween))",
      "MAP({1},LAMBDA(rand,rand))",
      "IF(TRUE,A1,1)",
      "IF(TRUE,S!A1,1)",
      "IF(TRUE,'My S'!A1,1)",
      "IF(TRUE,A:A,1)",
      "IF(TRUE,Sales,1)",
      "MYFN(1)",
      'INDIRECT("A1")',
      "T1[C]",
    ].forEach((text) => assert.equal(answersNoReference(text, isBuiltIn), false, text));
  });
});

describe("holdsDrawnChoice", () => {
  const choice = `IF(${HANDED_DRAW}>70,{1;2},{3;4})`;

  it("tells a choosing call handing a draw by name, alone or held, in a text that can answer no reference", () => {
    [choice, `CHOOSE(${HANDED_DRAW},1,2)`, `ABC.CLASS(${choice})`, `SUM(1,IF(TRUE,${choice},0))`, `IF(TRUE,IF(FALSE,1,${choice}),2)`].forEach((text) =>
      assert.equal(holdsDrawnChoice(text), true, text),
    );
  });

  it("leaves a draw handed outside any choice, a text that may answer a reference and a draw called", () => {
    [
      HANDED_DRAW,
      `SUM(${HANDED_DRAW},1)`,
      `IF(TRUE,1,2)+${HANDED_DRAW}`,
      `IF(TRUE,S!A1,${choice})`,
      `LET(v,${choice},v)`,
      `IF(${HANDED_DRAW}>70,S!A1,1)`,
      "SUM(IF(RAND()>0.5,1,2))",
      "IF(TRUE,1/0,IF(FALSE,RAND,SPARKLINE({1;2})))",
      "IF(TRUE,1/0,IF(FALSE,NOW,DSUM({1},1,1)))",
      "",
    ].forEach((text) => assert.equal(holdsDrawnChoice(text), false, text));
  });
});

describe("a choice handing a draw beside a function spelled like a cell", () => {
  it("answers as the same draw called through a LAMBDA", () => {
    const reader = (draw: string): string => `=INDEX(IF(${draw}+LOG10(1)>50,{1;2},{4;2}),1)&"|"&RAND()`;
    assert.equal(answer(reader(HANDED_DRAW)), answer(reader("REDUCE(1,{100},LAMBDA(a,b,RANDBETWEEN(a,b)))")));
    assert.equal(holdsDrawnChoice(`IF(${HANDED_DRAW}+LOG10(1)>50,{1;2},{4;2})`), true);
    assert.equal(holdsDrawnChoice(`IF(${HANDED_DRAW}+LOG10>50,{1;2},{4;2})`), false);
  });
});

describe("withoutOneValueFolds", () => {
  it("writes a REDUCE folding a one-value draw from a literal as its one value, outermost only", () => {
    assert.equal(withoutOneValueFolds(`${HANDED_DRAW}>50`), "0>50");
    assert.equal(withoutOneValueFolds("REDUCE(1,{1},RAND)+REDUCE(0,{2},RANDBETWEEN)"), "0+0");
    assert.equal(withoutOneValueFolds(`REDUCE(1,${HANDED_DRAW},RANDBETWEEN)+{1;2}>0+0+0`), "0+{1;2}>0+0+0");
  });

  it("scans sibling and nested folds in linear work", () => {
    const COPIES = 2000;
    const siblings = Array.from({ length: COPIES }, () => "REDUCE(1,{1},RAND)").join("+");
    assert.equal(withoutOneValueFolds(siblings), Array.from({ length: COPIES }, () => "0").join("+"));
    const nested = `${"REDUCE(A1,".repeat(COPIES)}REDUCE(1,{1},RAND)${",SUM)".repeat(COPIES)}`;
    assert.equal(withoutOneValueFolds(nested), `${"REDUCE(A1,".repeat(COPIES)}0${",SUM)".repeat(COPIES)}`);
  });

  it("keeps any other REDUCE, and text naming one", () => {
    [
      "X.REDUCE(1,{1},RAND)",
      "REDUCE (1,{1},RAND)",
      "REDUCE(1,{1},RANDARRAY)",
      "REDUCE(A1,{1},RAND)",
      "REDUCE(1,{1})",
      "REDUCE(1,{1},LAMBDA(a,b,RAND()))",
      'MAP({1},RAND)&"REDUCE(1,{1},RAND)"',
      "",
    ].forEach((text) => assert.equal(withoutOneValueFolds(text), text));
  });
});

describe("a choice deciding on an error around a handed draw", () => {
  ["IF(TRUE,1/0,%D)+0", "IFERROR(1/0,IF(TRUE,1/0,%D))", "IF(TRUE,1/0,%D)"].forEach((choice) =>
    ["=SUMIF(%E,1,%E)", "=COUNTBLANK(%E)"].forEach((template) => {
      const formula = template.replaceAll("%E", choice).replaceAll("%D", HANDED_DRAW);
      it(`keeps the error without reading the draw: ${formula}`, () => {
        assert.equal(answer(formula), "#DIV/0!");
        assert.equal(callsOf("REDUCE", formula), 0);
      });
    }),
  );
});

describe("a choice deciding on an error that may answer a table", () => {
  it("reads as the same choice calling the draw", () => {
    const choice = "IF(TRUE,1/0,IF(%D>0,{1;2},1))";
    [`=SUMIF(${choice},1,${choice})`, `=COUNTBLANK(${choice})`].forEach((formula) =>
      assert.equal(answer(formula.replaceAll("%D", HANDED_DRAW)), answer(formula.replaceAll("%D", "RANDBETWEEN(1,100)")), formula),
    );
  });
});

describe("a one-value fold outside a reference-free choice", () => {
  const fold = "REDUCE(1,{1},RANDBETWEEN)";
  [`${fold}+0*RAND()`, `IF(RAND()<0,B1,${fold})`].forEach((range) =>
    [
      ["COUNTIF(@,1)", 1],
      ["SUMIF(@,1)", 1],
      ["MATCH(1,@,0)", 1],
    ].forEach(([template, expected]) => {
      const formula = `=${String(template).replace("@", range)}`;
      it(`is read as the one-cell table it answers: ${formula}`, () => assert.equal(answer(formula), expected));
    }),
  );
});

describe("a text the reference-free scan must not take for a handed choice", () => {
  const fold = "REDUCE(1,{1},RANDBETWEEN)";
  [
    `IF(TRUE,1,${fold}+#N/A/B1)`,
    `IF(TRUE,1,${fold}+#DIV/0!/B1)`,
    `IF(TRUE,1,${fold}+#N/A/ B1)`,
    "IF(TRUE,1,REDUCE (1,{1},RANDBETWEEN))",
    `IF(TRUE,1,1B1+${fold})`,
    `IF(TRUE,1,1 #/B1+${fold})`,
    `IF(TRUE,1,1$B$1+${fold})`,
    `IF(TRUE,1,ABſ(1)+${fold})`,
    `IF(TRUE,1,1E+1B1+${fold})`,
  ].forEach((range) => {
    it(`refuses it and reads as before: ${range}`, () => {
      assert.equal(holdsDrawnChoice(range), false);
      [`=COUNTIF(${range},1)`, `=SUMIF(${range},1)`, `=MATCH(1,${range},0)`].forEach((formula) => assert.equal(answer(formula), 1, formula));
    });
  });
});

describe("a helper spelled where the evaluator makes no call", () => {
  [
    "1REDUCE(1,{1},RANDBETWEEN)",
    "1.REDUCE(1,{1},RANDBETWEEN)",
    "{REDUCE(1,{1},RANDBETWEEN)}",
    "1MAP({1},RAND)",
    "1E+1REDUCE(1,{1},RANDBETWEEN)",
    "1E-2MAP({1},RAND)",
    "{{1},MAP({1},RAND)}",
    "{{1},REDUCE(1,{1},RANDBETWEEN)}",
  ].forEach((spelled) => {
    const choice = `IF(TRUE,1/0,${spelled})`;
    it(`is no handed draw, and the repeated error is kept: ${spelled}`, () => {
      assert.equal(holdsDrawnChoice(choice), false);
      assert.equal(answer(`=SUMIF(${choice},1,${choice})`), "#DIV/0!");
    });
  });

  it("keeps a plain choice handing a draw, with an array argument, text and a signed exponent", () => {
    [`IF(${HANDED_DRAW}>1E+1,{1;2},{3;4})`, `IF(${HANDED_DRAW}>1.5E-1,{1,2;3,4},{5})`, `IF(${HANDED_DRAW}&"#/B1 $x"="a",{1},{2})`].forEach((text) =>
      assert.equal(holdsDrawnChoice(text), true, text),
    );
  });
});

describe("a choice handing a draw beside a whole row", () => {
  it("may answer a reference, so it is no reference-free choice", () => {
    assert.equal(holdsDrawnChoice(`IF(TRUE,1:1,${HANDED_DRAW})`), false);
    assert.equal(holdsDrawnChoice(`IF(TRUE,A:A,${HANDED_DRAW})`), false);
  });
});
