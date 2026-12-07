// A reference across several sheets (`Jan:Mar!A1`) reads the area on every sheet from the first to the last,
// in tab order, for the functions Microsoft lists (#503). Rerun the generated checks with THREE_D_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withSheetSpansWritten } from "../../src/engine/threeDReferences.ts";
import { referencedAreas } from "../../src/core/errorOrigins.ts";
import { dependentCells } from "../../src/core/dependentCells.ts";
import { explainCells } from "../../src/core/explainCells.ts";
import { calculationErrors } from "../../src/core/calculationErrors.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, SheetData } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

type Written = string | number | boolean;
const sheet = (name: string, column: Written[]): SheetData => ({ name, data: column.map((v) => [{ v }]) });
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

  it("is #REF! when an end names no sheet or it stands at the top, #NAME? in brackets, #VALUE! as another argument", () => {
    assert.equal(withSheetSpansWritten("SUM(Jan:Dec!A1)", MONTHS), "SUM(#REF!)");
    assert.equal(withSheetSpansWritten("Jan:Mar!A1", MONTHS), "#REF!");
    assert.equal(withSheetSpansWritten("-Jan:Mar!A1:B2+1", MONTHS), "-#REF!+1");
    assert.equal(withSheetSpansWritten("(Jan:Mar!A1)", MONTHS), "(#NAME?)");
    assert.equal(withSheetSpansWritten("SUM((Jan:Mar!A1:B2,B2))", MONTHS), "SUM((#NAME?,B2))");
    assert.equal(withSheetSpansWritten("IF(TRUE,(Jan:Mar!A1))", MONTHS), "IF(TRUE,(#NAME?))");
    assert.equal(withSheetSpansWritten("LAMBDA(r,SUM(r))(Jan:Mar!A1)", MONTHS), "LAMBDA(r,SUM(r))(#VALUE!)");
    assert.equal(withSheetSpansWritten("SUM(Jan:Mar!A1*2)", MONTHS), "SUM(#VALUE!*2)");
    assert.equal(withSheetSpansWritten("VLOOKUP(1,Jan:Mar!A1:B2,2)", MONTHS), "VLOOKUP(1,#VALUE!,2)");
    assert.equal(withSheetSpansWritten("SUMPRODUCT(Jan:Mar!A1)", MONTHS), "SUMPRODUCT(#VALUE!)");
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

const baseSeed = Number(process.env.THREE_D_SEED ?? Date.now() % 1_000_000);
const GENERATED_RUNS = 120;
const ROWS = 3;
const VALUES: Written[] = [0, 1, -2, 3.5, 7, 12, "x", "", true, "=1/0"];
// The listed functions that take one argument, and those that take an array and one more.
const LIST_CALLS = ["SUM", "AVERAGE", "AVERAGEA", "COUNT", "COUNTA", "MAX", "MAXA", "MIN", "MINA", "MEDIAN", "PRODUCT", "STDEV.S", "VAR.P", "VARA"];
const ARRAY_CALLS = ["LARGE(#,2)", "SMALL(#,1)", "PERCENTILE.INC(#,0.4)", "QUARTILE(#,1)", "TRIMMEAN(#,0.2)", "RANK(7,#)", "PERCENTRANK(#,3)"];

const generatedColumns = (random: Random, count: number): Written[][] =>
  Array.from({ length: count }, () => Array.from({ length: ROWS }, () => pick(random, VALUES)));
const bookOf = (columns: Written[][]): SheetData[] => columns.map((column, index) => sheet(`Page${index}`, column));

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

// Where a span stands alone: a whole argument of a listed function reads its areas; in brackets it is #NAME?, at the
// top level #REF!, as another argument #VALUE!; a sheet missing from the book is #REF! anywhere. A space beside the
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
  ["SUM(#*2)", "#VALUE!"],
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
