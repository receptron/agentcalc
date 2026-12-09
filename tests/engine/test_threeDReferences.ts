// A reference across several sheets (`Jan:Mar!A1`) reads the area on every sheet from the first to the last,
// in tab order, for the functions Microsoft lists (#503). Rerun the generated checks with THREE_D_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withSheetSpansWritten } from "../../src/engine/threeDReferences.ts";
import { keepsReference } from "../../src/engine/parameterClasses.ts";
import { referencedAreas } from "../../src/core/errorOrigins.ts";
import { dependentCells } from "../../src/core/dependentCells.ts";
import { explainCells } from "../../src/core/explainCells.ts";
import { calculationErrors } from "../../src/core/calculationErrors.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, SheetData } from "../../src/engine/types.ts";
import type { SpreadsheetSheet } from "../../src/core/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

type Written = string | number | boolean;
/** A sheet both the engine and the agent-facing readers take. */
type BookSheet = SheetData & SpreadsheetSheet;

const sheet = (name: string, column: Written[]): BookSheet => ({ name, data: column.map((v) => [{ v }]) });
const MONTHS = ["Jan", "Feb", "Mar", "My Apr"];
const BOOK = [sheet("Jan", [1, 2, 3]), sheet("Feb", [10, "x", 30]), sheet("Mar", [100, 200, ""]), sheet("My Apr", [1000, 2000, 3000])];

/** What `formula` answers in A1 of a sheet after the book. */
function answer(formula: string, book: SheetData[] = BOOK): CellValue {
  const out = new SpreadsheetEngine().calculateWorkbook([...book, sheet("Out", [formula])]);
  return out.at(-1)?.data[0]?.[0] ?? "";
}

describe("withSheetSpansWritten", () => {
  it("writes the area on each sheet from the first to the last, as a union, in a listed function", () => {
    assert.equal(withSheetSpansWritten("SUM(Jan:Mar!A1)", MONTHS), "SUM(('Jan'!A1,'Feb'!A1,'Mar'!A1))");
    assert.equal(withSheetSpansWritten("LARGE( Jan:Feb!$A$1:B2 ,2)", MONTHS), "LARGE( ('Jan'!$A$1:B2,'Feb'!$A$1:B2) ,2)");
    assert.equal(withSheetSpansWritten("RANK(5,Feb:Mar!A:A)", MONTHS), "RANK(5,('Feb'!A:A,'Mar'!A:A))");
    assert.equal(withSheetSpansWritten("COUNT(Jan:Feb!1:2)", MONTHS), "COUNT(('Jan'!1:2,'Feb'!1:2))");
    assert.equal(withSheetSpansWritten("SUM(Jan:Feb!A1 : B2)", MONTHS), "SUM(('Jan'!A1:B2,'Feb'!A1:B2))");
  });

  it("reads the quoted forms, names in any case, the ends in either order and a span of one sheet", () => {
    assert.equal(withSheetSpansWritten("SUM('Mar:My Apr'!A1)", MONTHS), "SUM(('Mar'!A1,'My Apr'!A1))");
    assert.equal(withSheetSpansWritten("SUM('Mar':'My Apr'!A1)", MONTHS), "SUM(('Mar'!A1,'My Apr'!A1))");
    assert.equal(withSheetSpansWritten("SUM(jan:FEB!A1)", MONTHS), "SUM(('Jan'!A1,'Feb'!A1))");
    assert.equal(withSheetSpansWritten("SUM(Feb:Jan!A1)", MONTHS), "SUM(('Jan'!A1,'Feb'!A1))");
    assert.equal(withSheetSpansWritten("SUM(Feb:Feb!A1)", MONTHS), "SUM('Feb'!A1)");
    assert.equal(withSheetSpansWritten("SUM('It''s:It''s'!A1)", ["It's"]), "SUM('It''s'!A1)");
  });

  it("is #REF! when an end names no sheet or it is read as a value, #NAME? in brackets, #VALUE! passed to no reader", () => {
    assert.equal(withSheetSpansWritten("SUM(Jan:Dec!A1)", MONTHS), "SUM(#REF!)");
    assert.equal(withSheetSpansWritten("Jan:Mar!A1", MONTHS), "#REF!");
    assert.equal(withSheetSpansWritten("-Jan:Mar!A1:B2+1", MONTHS), "-#REF!+1");
    assert.equal(withSheetSpansWritten("(Jan:Mar!A1)", MONTHS), "(#NAME?)");
    assert.equal(withSheetSpansWritten("SUM((Jan:Mar!A1:B2,B2))", MONTHS), "SUM((#NAME?,B2))");
    assert.equal(withSheetSpansWritten("IF(TRUE,(Jan:Mar!A1))", MONTHS), "IF(TRUE,(#NAME?))");
    assert.equal(withSheetSpansWritten("SUM(Jan:Mar!A1*2)", MONTHS), "SUM(#REF!*2)");
    assert.equal(withSheetSpansWritten("ABS(Jan:Mar!A1)", MONTHS), "ABS(#REF!)");
    assert.equal(withSheetSpansWritten("VLOOKUP(1,Jan:Mar!A1:B2,2)", MONTHS), "VLOOKUP(1,#VALUE!,2)");
    assert.equal(withSheetSpansWritten("SUMPRODUCT(Jan:Mar!A1)", MONTHS), "SUMPRODUCT(#REF!)");
    assert.equal(withSheetSpansWritten("ROWS(Jan:Mar!A1)", MONTHS), "ROWS(#VALUE!)");
    assert.equal(withSheetSpansWritten("IF(TRUE,Jan:Mar!A1)", MONTHS), "IF(TRUE,#VALUE!)");
    assert.equal(withSheetSpansWritten("SUM(IFS(TRUE,Jan:Mar!A1))", MONTHS), "SUM(IFS(TRUE,#VALUE!))");
    assert.equal(withSheetSpansWritten("ERROR.TYPE(IF(TRUE,Jan:Mar!A1))", MONTHS), "ERROR.TYPE(IF(TRUE,#VALUE!))");
  });

  it("writes the areas where IF, CHOOSE, a LET name or a LAMBDA argument passes the span on to a listed function", () => {
    const areas = "('Jan'!A1,'Feb'!A1,'Mar'!A1)";
    assert.equal(withSheetSpansWritten("SUM(IF(TRUE,Jan:Mar!A1))", MONTHS), `SUM(IF(TRUE,${areas}))`);
    assert.equal(withSheetSpansWritten("COUNT(CHOOSE(2,0,IF(A1,Jan:Mar!A1)))", MONTHS), `COUNT(CHOOSE(2,0,IF(A1,${areas})))`);
    assert.equal(withSheetSpansWritten("LET(x,Jan:Mar!A1,y,x,SUM(x)+MAX(y))", MONTHS), `LET(x,${areas},y,x,SUM(x)+MAX(y))`);
    assert.equal(withSheetSpansWritten("LAMBDA(r,SUM(r))(Jan:Mar!A1)", MONTHS), `LAMBDA(r,SUM(r))(${areas})`);
    assert.equal(withSheetSpansWritten("SUM(LAMBDA(r,r)(Jan:Mar!A1))", MONTHS), `SUM(LAMBDA(r,r)(${areas}))`);
    assert.equal(withSheetSpansWritten("SUM(LET(x,Jan:Mar!A1,x))", MONTHS), `SUM(LET(x,${areas},x))`);
  });

  it("writes #VALUE! where a name holding the span is used anywhere but in a listed function", () => {
    assert.equal(withSheetSpansWritten("LET(x,Jan:Mar!A1,SUM(x)+ROWS(x))", MONTHS), "LET(x,#VALUE!,SUM(x)+ROWS(x))");
    assert.equal(withSheetSpansWritten("LET(x,Jan:Mar!A1,LET(x,5,SUM(x)))", MONTHS), "LET(x,#VALUE!,LET(x,5,SUM(x)))");
    assert.equal(withSheetSpansWritten("LET(x,Jan:Mar!A1,LET(y,5,SUM(x,y)))", MONTHS), "LET(x,('Jan'!A1,'Feb'!A1,'Mar'!A1),LET(y,5,SUM(x,y)))");
    assert.equal(withSheetSpansWritten("LET(f,LAMBDA(r,SUM(r)),f(Jan:Mar!A1))", MONTHS), "LET(f,LAMBDA(r,SUM(r)),f(#VALUE!))");
    assert.equal(withSheetSpansWritten("LET(x,Jan:Mar!A1,1)", MONTHS), "LET(x,#VALUE!,1)");
  });

  it("leaves alone what is no reference across sheets", () => {
    [
      "SUM(Jan!A1:B2)",
      "SUM(A1:B2)",
      `"Jan:Mar!A1"&A1`,
      "SUM(A1:Jan!A2)",
      "SUM(Jan!A1:Jan!A2)",
      "Jan:Mar",
      "SUM(A:B)",
      "SUM(Jan:Mar!A1 : #N/A)",
      "SUM(Jan:Mar!A1:B2 :C3)",
    ].forEach((formula) => assert.equal(withSheetSpansWritten(formula, MONTHS), formula, formula));
  });
});

describe("a listed function over a reference across sheets", () => {
  it("reads every sheet of the span, skipping text and blanks in it", () => {
    assert.equal(answer("=SUM(Jan:Mar!A1)"), 111);
    assert.equal(answer("=SUM('Jan:My Apr'!A1:A3)"), 6346);
    assert.equal(answer("=COUNT(Jan:Mar!A1:A3)"), 7);
    assert.equal(answer("=COUNTA(Jan:Mar!A1:A3)"), 8);
    assert.equal(answer("=MAX(jan:mar!A:A)"), 200);
    assert.equal(answer("=LARGE(Jan:Mar!A1:A3,2)"), 100);
    assert.equal(answer("=SMALL(Feb:Mar!A1:A3,1)"), 10);
    assert.equal(answer("=RANK(30,Jan:Mar!A1:A3)"), 3);
    assert.equal(answer("=MEDIAN(Jan:Feb!A1:A3)"), 3);
  });

  it("answers #REF! for a missing sheet or at the top, #NAME? in brackets, #VALUE! elsewhere, which IFERROR catches", () => {
    assert.equal(answer("=SUM(Jan:Dec!A1)"), "#REF!");
    assert.equal(answer("=Jan:Mar!A1"), "#REF!");
    assert.equal(answer("=Jan:Mar!A1+1"), "#REF!");
    assert.equal(answer("=SUM((Jan:Mar!A1:A3))"), "#NAME?");
    assert.equal(answer("=ERROR.TYPE(SUM((Jan:Mar!A1:A3)))"), 5);
    assert.equal(answer("=COUNTA((Jan:Mar!A1))"), 1);
    assert.equal(answer("=SUM(Jan:Mar!A1 : A3)"), answer("=SUM(Jan:Mar!A1:A3)"));
    assert.equal(answer("=SUM(Jan:Mar!A1 : #N/A)"), "#N/A");
    assert.equal(answer("=SUM('Jan':'Mar'!A1)"), 111);
    assert.equal(answer("=IFERROR(SUMPRODUCT(Jan:Mar!A1),-1)"), -1);
  });
});

describe("Excel's recorded answers for a span by where it ends (selected_arm_3d)", () => {
  const book = [sheet("Sa", [3]), sheet("Sb", [4]), sheet("Sc", [5])];
  const RECORDED: readonly (readonly [string, CellValue])[] = [
    ["=ABS(Sa:Sb!A1)", "#REF!"],
    ["=SUMPRODUCT(Sa:Sb!A1)", "#REF!"],
    ["=SUM(IF(TRUE,Sa:Sb!A1))", 7],
    ["=SUM(IF(FALSE,0,Sa:Sb!A1))", 7],
    ["=SUM(CHOOSE(2,0,Sa:Sb!A1))", 7],
    ["=SUM(IF(TRUE,Sa:Sc!A1))", 12],
    ["=AVERAGE(CHOOSE(1,Sa:Sb!A1))", 3.5],
    ["=COUNT(IF(TRUE,Sa:Sb!A1))", 2],
    ["=LET(x,Sa:Sb!A1,SUM(x))", 7],
    ["=LET(x,IF(TRUE,Sa:Sb!A1),SUM(x))", 7],
    ["=LAMBDA(r,SUM(r))(CHOOSE(1,Sa:Sb!A1))", 7],
    ["=IF(TRUE,Sa:Sb!A1)", "#VALUE!"],
    ["=ERROR.TYPE(IF(TRUE,Sa:Sb!A1))", 3],
    ["=SUMPRODUCT(IF(TRUE,Sa:Sb!A1))", "#VALUE!"],
    ["=SUM(IFS(TRUE,Sa:Sb!A1))", "#VALUE!"],
    ["=SUM(SWITCH(1,1,Sa:Sb!A1))", "#VALUE!"],
    ["=ROWS(IF(TRUE,Sa:Sb!A1))", "#VALUE!"],
    ["=ISREF(IF(TRUE,Sa:Sb!A1))", false],
    ["=SUM(Sa:Sb!A1 B2)", "#VALUE!"],
  ];
  it("matches each", () => RECORDED.forEach(([formula, excel]) => assert.deepEqual(answer(formula, book), excel, formula)));
});

describe("a union given to a function that reads one array", () => {
  it("is read area by area, as Excel reads it", () => {
    const book = [sheet("S", [1, 4, 2])];
    assert.equal(answer("=LARGE((S!A1,S!A2:A3),2)", book), 2);
    assert.equal(answer("=PERCENTILE((S!A1,S!A2:A3),0.5)", book), 2);
    assert.equal(answer("=RANK(4,(S!A1,S!A2:A3))", book), 1);
    assert.equal(answer("=TRIMMEAN((S!A1,S!A2:A3),0)", book), answer("=AVERAGE(S!A1:A3)", book));
  });
});

describe("the readers of a formula's references", () => {
  it("name the area on every sheet of the span", () => {
    const names = BOOK.map((each) => each.name);
    const areas = referencedAreas("=SUM(Jan:Mar!A1:A2)", "Out", names).map((area) => `${area.sheet}!${area.top},${area.bottom}`);
    assert.deepEqual(areas, ["Jan!0,1", "Feb!0,1", "Mar!0,1"]);
  });

  it("list the formula as a dependent of a cell on a middle sheet, and explain what it reads", () => {
    const book = [...BOOK, sheet("Out", ["=SUM(Jan:Mar!A1)"])];
    assert.match(dependentCells(book, ["Feb!A1"]).join("\n"), /Out!A1/);
    assert.match(explainCells(book, ["Out!A1"]).join("\n"), /Feb!A1/);
  });

  it("follow an error into the sheet it starts on", () => {
    const book = [sheet("Jan", [1]), sheet("Feb", ["=1/0"]), sheet("Mar", [3]), sheet("Out", ["=SUM(Jan:Mar!A1)"])];
    const errors = calculationErrors(book);
    assert.equal(errors.originCount, 1);
    assert.match(JSON.stringify(errors.origins), /Feb!A1/);
  });
});

const baseSeed = Number(process.env["THREE_D_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_RUNS = 120;
const ROWS = 3;
const VALUES: Written[] = [0, 1, -2, 3.5, 7, 12, "x", "", true, "=1/0"];
// The listed functions that take one argument, and those that take an array and one more.
const LIST_CALLS = ["SUM", "AVERAGE", "AVERAGEA", "COUNT", "COUNTA", "MAX", "MAXA", "MIN", "MINA", "MEDIAN", "PRODUCT", "STDEV.S", "VAR.P", "VARA"];
const ARRAY_CALLS = ["LARGE(#,2)", "SMALL(#,1)", "PERCENTILE.INC(#,0.4)", "QUARTILE(#,1)", "TRIMMEAN(#,0.2)", "RANK(7,#)", "PERCENTRANK(#,3)"];

const generatedColumns = (random: Random, count: number): Written[][] =>
  Array.from({ length: count }, () => Array.from({ length: ROWS }, () => pick(random, VALUES)));
const bookOf = (columns: Written[][]): BookSheet[] => columns.map((column, index) => sheet(`Page${index}`, column));

const close = (left: CellValue, right: CellValue): boolean =>
  typeof left === "number" && typeof right === "number" ? Math.abs(left - right) <= 1e-9 * Math.max(1, Math.abs(right)) : left === right;

describe(`a span answers as its sheets' areas stacked in one column (seed ${baseSeed})`, () => {
  it("for every listed function over generated sheets", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_RUNS }).forEach(() => {
      const columns = generatedColumns(random, 2 + Math.floor(random() * 3));
      const book = bookOf(columns);
      const ends = [Math.floor(random() * book.length), Math.floor(random() * book.length)];
      const [from, to] = [Math.min(...ends), Math.max(...ends)];
      const call = pick(random, [...LIST_CALLS.map((name) => `${name}(#)`), ...ARRAY_CALLS]);
      const across = answer(`=${call.replace("#", `Page${from}:Page${to}!A1:A${ROWS}`)}`, book);
      const rows = (to - from + 1) * ROWS;
      // The same values in one column of one sheet, sheet after sheet: what the span reads, in its order.
      const stack = sheet("Stack", columns.slice(from, to + 1).flat());
      const inOne = answer(`=${call.replace("#", `Stack!A1:A${rows}`)}`, [...book, stack]);
      assert.ok(close(across, inOne), `seed ${baseSeed}: ${call} over Page${from}:Page${to}: ${String(across)} vs ${String(inOne)}`);
    });
  });
});

// Where a span stands alone: a listed function reads its areas, also passed on by IF, CHOOSE, LET or LAMBDA; in brackets
// it is #NAME?, read as a value #REF!, passed to no reader #VALUE!; a sheet missing from the book is #REF! anywhere. A space beside the
// `:` of its area, or of a chain it joins, changes nothing.
const SPANS = ["Jan:Mar!A1", "Jan:Mar!A1:A3", "mar:feb!A:A", "Feb:Mar!1:2", "'Jan:Mar'!A2", "'Jan':'My Apr'!A1:A2", "Feb:'My Apr'!A3", "Jan:Dec!A1"];
const PLACED: readonly (readonly [string, string | null])[] = [
  ["#", "#REF!"],
  ["-#", "#REF!"],
  ["#+1", "#REF!"],
  ["(#)", "#NAME?"],
  ["SUM((#))", "#NAME?"],
  ["SUM((#,B2))", "#NAME?"],
  ["IF(TRUE,(#))", "#NAME?"],
  ["ERROR.TYPE(SUM((#)))", "#NAME?"],
  ["IF(TRUE,#)", "#VALUE!"],
  ["ROWS(#)", "#VALUE!"],
  ["SUM(#*2)", "#REF!"],
  ["ABS(#)", "#REF!"],
  ["SUMPRODUCT(#)", "#REF!"],
  ["COUNTIF(#,1)", "#VALUE!"],
  ["SUM(IFS(TRUE,#))", "#VALUE!"],
  ["ROWS(CHOOSE(1,#))", "#VALUE!"],
  ["SUM(# B2)", "#VALUE!"],
  ["SUM(IF(TRUE,#))", null],
  ["LET(x,#,COUNT(x))", null],
  ["LAMBDA(r,MAX(r))(#)", null],
  ["SUM(#)", null],
  ["COUNT( # )", null],
  ["LARGE(#,1)", null],
];
const TAILS = ["", ":#N/A", ":5", ":A9"];

/** `text` with a space put, by `random`, on either side of each `:` outside quotes and sheet names. */
const spaced = (text: string, random: Random): string =>
  text.replaceAll(/(?<=[A-Za-z0-9$]):(?=[A-Za-z0-9$#])/g, (colon, offset: number) =>
    text.lastIndexOf("!", offset) === -1 ? colon : `${pick(random, ["", " "])}:${pick(random, ["", " "])}`,
  );

describe(`where a lone span stands decides its answer (seed ${baseSeed})`, () => {
  it("as its areas, #NAME?, #REF! or #VALUE!, and a space beside `:` changes nothing", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_RUNS }).forEach(() => {
      const [span, [place, error], tail] = [pick(random, SPANS), pick(random, PLACED), pick(random, TAILS)];
      const written = place.replaceAll("#", span + tail);
      const standsFor = span.includes("Dec") ? "#REF!" : error;
      const expected = tail === "" && standsFor !== null ? answer(`=${place.replaceAll("#", standsFor)}`) : answer(`=${written}`);
      const message = `seed ${baseSeed}: =${written}`;
      assert.deepEqual(answer(`=${spaced(written, random)}`), expected, message);
      if (tail === "") assert.deepEqual(answer(`=${written}`), expected, message);
    });
  });
});

// A span wrapped in generated layers, each knowing what it makes of a reference: an operator reads it as a value; a
// function keeps it a reference where its argument takes one, read by a listed function; IF, CHOOSE, LET and LAMBDA
// pass it on. The written formula holds the areas where it is read, #REF! where read as a value, else #VALUE!.
type Reach = "read" | "value" | "reference";
interface Layer {
  readonly wrap: (inner: string) => string;
  /** The span's end at this layer, or undefined when it is passed on. */
  readonly end: (passed: boolean) => Reach | undefined;
}
const LAYER_READERS = ["SUM", "COUNT", "MAX", "LARGE", "RANK", "STDEV.S"];
const LAYER_OTHERS = ["ABS", "SUMPRODUCT", "ROWS", "COUNTIF", "INDEX", "TYPE", "ISREF", "IFS", "SWITCH", "N", "MATCH", "OFFSET"];
const asValue = (passed: boolean): Reach => (passed ? "reference" : "value");
const OPERATORS: Layer[] = ["#*2", "-#", '#&"a"', "1+#"].map((form) => ({ wrap: (inner) => form.replace("#", inner), end: asValue }));
const PASSERS: Layer[] = ["IF(A1>0,#)", "IF(TRUE,0,#)", "CHOOSE(2,0,#)", "LET(x,#,x)", "LAMBDA(r,r)(#)"].map((form) => ({
  wrap: (inner) => form.replace("#", inner),
  end: () => undefined,
}));

function callLayer(random: Random): Layer {
  const name = pick(random, [...LAYER_READERS, ...LAYER_OTHERS]);
  const index = Math.floor(random() * 3);
  return {
    wrap: (inner) => `${name}(${[...Array.from({ length: index }, () => "1"), inner, "1"].join(",")})`,
    end: (passed) => (keepsReference(name, index, false) ? (LAYER_READERS.includes(name) ? "read" : "reference") : asValue(passed)),
  };
}

const layerOf = (random: Random): Layer => (random() < 0.5 ? callLayer(random) : pick(random, random() < 0.5 ? OPERATORS : PASSERS));

interface Layered {
  readonly formula: string;
  readonly passed: boolean;
  readonly reach?: Reach;
}

/** `sofar` wrapped in `layer`, unless the span already ended. */
const wrapped = (sofar: Layered, layer: Layer): Layered => {
  if (sofar.reach !== undefined) return sofar;
  const reach = layer.end(sofar.passed);
  return reach === undefined ? { formula: layer.wrap(sofar.formula), passed: true } : { formula: layer.wrap(sofar.formula), passed: sofar.passed, reach };
};

/** A generated formula around `span` and what the span ends as in it. */
function layered(random: Random, span: string): { formula: string; reach: Reach } {
  const layers = Array.from({ length: 1 + Math.floor(random() * 3) }, () => layerOf(random));
  const outcome = layers.reduce(wrapped, { formula: span, passed: false });
  return { formula: outcome.formula, reach: outcome.reach ?? asValue(outcome.passed) };
}

const WRITTEN_AS: Readonly<Record<Reach, RegExp>> = { read: /'Jan'!/, value: /#REF!/, reference: /#VALUE!/ };

describe(`a span passed through generated layers (seed ${baseSeed})`, () => {
  it("is written as its areas, #REF! or #VALUE! by where it ends", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_RUNS }).forEach(() => {
      const { formula, reach } = layered(random, pick(random, ["Jan:Mar!A1", "Jan:Feb!A1:B2", "'Jan:Mar'!B:B"]));
      assert.match(withSheetSpansWritten(formula, MONTHS), WRITTEN_AS[reach], `seed ${baseSeed}: ${formula} ends ${reach}`);
    });
  });
});
