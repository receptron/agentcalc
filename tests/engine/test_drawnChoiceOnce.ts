// A choice that hands a draw to a helper by name (`IF(REDUCE(1,{100},RANDBETWEEN)>70,…)`) and can answer no reference is
// decided once, where it is read, by INDEX, the concentration functions, the series readers and LET alike (#539): the
// answer is the one the chosen branch written out gives, and a later draw in the cell is the second.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { handsDrawByName } from "../../src/engine/answersAlike.ts";
import { answersNoReference } from "../../src/engine/drawnChoiceText.ts";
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
    const choice = `IF(${HANDED_DRAW}>40,{1;2},1/0)`;
    const fours = choice.replace("1/0", "{3;4}");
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
const PARITY_CHOICES = ["IF(%D>%K,{1;2},{2;1})", "CHOOSE(1+(%D>%K),{1;2},{3;4})", "IFS(%D>%K,{2;1},TRUE,{1;2})", "SWITCH(%D>%K,TRUE,{1;2},{3;4})"];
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

// Called, a choice that decides on an error without drawing loses it at a range place; handed, it keeps it as main does.
describe("a choice deciding on an error before the draw it hands", () => {
  it("answers as the choice holding no draw", () => {
    PARITY_READERS.forEach((reader) => {
      const formula = written(reader, "IF(TRUE,1/0,%D)");
      assert.equal(answer(formula.replace("%D", HANDED_DRAW)), answer(formula.replace("%D", "ABS(1)")), formula);
    });
  });
});

describe("handsDrawByName", () => {
  it("sees a drawing function handed by name, by its spelling", () => {
    [HANDED_DRAW, "MAP({1},RAND)", "IF(TRUE,SCAN(0,{1},randbetween))", "LET(f,NOW,f())", "LET(rand,S!A1,rand)"].forEach((text) =>
      assert.equal(handsDrawByName(text), true, text),
    );
  });

  it("sees no draw that is called, quoted, a reference or another name", () => {
    ["RAND()", "REDUCE(1,{100},SUM)", 'IF(TRUE,"RAND")', "RANDBETWEEN(1,2)", "S!A1", "", "RANDS", "TRUE"].forEach((text) =>
      assert.equal(handsDrawByName(text), false, text),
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
      "",
    ].forEach((text) => assert.equal(holdsDrawnChoice(text), false, text));
  });
});
