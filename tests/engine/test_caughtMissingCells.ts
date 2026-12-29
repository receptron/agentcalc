import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withCaughtMissingCellsAsErrors } from "../../src/engine/caughtMissingCells.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const SHEETS = ["S", "Other", "My Sheet"];
const isSheet = (name: string): boolean => SHEETS.some((sheet) => sheet.toUpperCase() === name.toUpperCase());
const read = (formula: string): string => withCaughtMissingCellsAsErrors(formula, isSheet);

describe("withCaughtMissingCellsAsErrors in the shape it permits", () => {
  it("reads the issue's rows", () => {
    assert.equal(read("SUM(IFERROR(Missing!A1,1),RAND())"), "SUM(IFERROR(#REF!,1),RAND())");
    assert.equal(read("IFERROR(Missing!A1,1)+RAND()"), "IFERROR(#REF!,1)+RAND()");
  });

  it("reads a quoted, anchored, spaced or lower-case cell, a sheet named like a function, and every catch", () => {
    assert.equal(read("IFERROR( 'My Missing'!$B$2 , 1)"), "IFERROR( #REF! , 1)");
    assert.equal(read("iferror(missing!a1,1)"), "iferror(#REF!,1)");
    assert.equal(read("IFERROR(IF!A1,1)+RAND()"), "IFERROR(#REF!,1)+RAND()");
    assert.equal(read("IFERROR('R1C1'!A1,1)+IFERROR('TRUE'!B2,2)"), "IFERROR(#REF!,1)+IFERROR(#REF!,2)");
    assert.equal(read("-IFERROR(Missing!A1,1)*2^IFERROR(Gone!C3,$A$4)/RAND()"), "-IFERROR(#REF!,1)*2^IFERROR(#REF!,$A$4)/RAND()");
    assert.equal(read("SUM(SUM(IFERROR(Missing!A1,B1)),2.5)"), "SUM(SUM(IFERROR(#REF!,B1)),2.5)");
  });

  it("keeps a sheet the workbook has, in any case", () => {
    ["IFERROR(S!A1,1)", "IFERROR(other!B2,1)", "IFERROR('my sheet'!A1,1)"].forEach((formula) => assert.equal(read(formula), formula));
  });
});

describe("withCaughtMissingCellsAsErrors outside the shape it permits", () => {
  const unchanged = (formulas: readonly string[]): void => formulas.forEach((formula) => assert.equal(read(formula), formula, formula));

  it("leaves a first argument that is more or less than one named cell", () => {
    unchanged(["IFERROR(Missing!A1:B2,1)", "IFERROR(Missing!A:A,1)", "IFERROR(Missing!1:1,1)", "IFERROR(Jan:Mar!A1,1)", "IFERROR(Missing!A1#,1)"]);
    unchanged(["IFERROR(Missing!A1+1,1)", "IFERROR(Missing!A1 B1,1)", "IFERROR((Missing!A1),1)", "IFERROR(Missing!A1%,1)", "IFERROR(Missing!A1)"]);
    unchanged(["IFERROR(1,Missing!A1)", "IFERROR(,Missing!A1)", "IFERROR(''!A1,1)", "IFERROR('M]'!A1,1)", "IFERROR(XFE1!A1,1)", "IFERROR(Missing!A01,1)"]);
    unchanged(["IFERROR(R1C1!A1,1)", "IFERROR(TRUE!A1,1)", "IFERROR(A0!A1,1)", "IFERROR(A01!A1,1)", "IFERROR(R!A1,1)", "IFERROR(c2!A1,1)"]);
    unchanged(["IFERROR($!A1,1)", "IFERROR(\\!A1,1)", "IFERROR(Missing!A1,1)+ſUM(1)", "IFERROR(Missing!A1,1)+1SUM(1)", "IFERROR(Missing!A1,1)+2A1"]);
  });

  it("leaves a catch that does not stand as a value at the top or in SUM", () => {
    unchanged(["SUM(B1:IFERROR(Missing!A1,1))", "IFERROR(Missing!A1,1):A2", "SUM(IFERROR(Missing!A1,1)):A2", "IFERROR(Missing!A1,1) A1"]);
    unchanged(["IFERROR(Missing!A1,1)%", "(IFERROR(Missing!A1,1))", "SUMIF(IFERROR(Missing!A1,1),5)", "{1,IFERROR(Missing!A1,1),2}"]);
    unchanged(["IFERROR(Missing!A1,IFERROR(Missing!A2,1))", "SUM(IFERROR(Missing!A1,1),IFERROR(Missing!A2,1):A3)"]);
  });

  it("leaves any piece but numbers, own cells, + - * / ^, brackets, SUM, RAND and caught IFERROR calls", () => {
    unchanged(["SUM(IFERROR(Missing!A1,1),IF(RAND()<0.5,1,2))", "IFERROR(Missing!A1,1)>RAND()", "IFERROR(Missing!A1,1)&RAND()", "IFERROR(Missing!A1,{1;2})"]);
    unchanged(["SUM(IFERROR(Missing!A1,1),LET(x,2,x))", "IFERROR(Missing!A1,1)+LEN(FORMULATEXT(C1))", 'IFERROR(Missing!A1,"x")', "IFERROR(Missing!A1,#N/A)"]);
    unchanged(["SUM(IFERROR(Missing!A1,1),Missing!B1)", "SUM(IFERROR(Missing!A1,1),S!A1)", "SUM(IFERROR(Missing!A1,1),A1:A2)", "IFERROR(Missing!A1,MyName)"]);
    unchanged(["SUM(IFERROR(Missing!A1,1),IFERROR(RAND(),2))", "IFERROR(Missing!A1,1)+XLOOKUP(2,A1:A2,B1:B2)", "SUM(IFERROR(Missing!A1,1),Table1[x])"]);
  });

  it("leaves a value invoked, intersected or united", () => {
    unchanged(["IFERROR(Missing!A1,1)+SUM(1)(2)", "IFERROR(Missing!A1,1)+SUM(1) (2)", "IFERROR(Missing!A1,1)+A1 B1", "IFERROR(Missing!A1,1)+1 2"]);
    unchanged(["IFERROR(Missing!A1,1)+SUM((A1,B1))", "IFERROR(Missing!A1,1)+(A1,B1)", "IFERROR(Missing!A1,1),A1", "SUM(IFERROR(Missing!A1,1)+(1,2))"]);
    unchanged(["IFERROR(Missing!A1,1)+A1(2)", "IFERROR(Missing!A1,1)+2(3)", "(1)(IFERROR(Missing!A1,1))"]);
  });

  it("reads spaces beside an operator, bracket, comma or the edge, and grouping brackets, empty ones too", () => {
    assert.equal(read(" IFERROR(Missing!A1,1) + RAND() "), " IFERROR(#REF!,1) + RAND() ");
    assert.equal(read("IFERROR(Missing!A1,1)*(2+RAND())"), "IFERROR(#REF!,1)*(2+RAND())");
    assert.equal(read("SUM( IFERROR(Missing!A1,1) , (RAND()) )"), "SUM( IFERROR(#REF!,1) , (RAND()) )");
    assert.equal(read("IFERROR(Missing!A1,1)+RAND()+()"), "IFERROR(#REF!,1)+RAND()+()");
  });

  it("leaves IFERROR named apart from a call, a spaced call and unpaired brackets", () => {
    unchanged([
      "LET(IFERROR,1,IFERROR(Missing!A1,2))",
      "IFERROR (Missing!A1,1)",
      "IFERROR(Missing!A1,1",
      "IFERROR(Missing!A1,1))",
      '"IFERROR(Missing!A1,1)"&RAND()',
    ]);
  });

  it("answers empty, malformed and catcher-free text as written", () => {
    unchanged(["", " ", "(", ")", ",", "IFERROR", "IFERROR(", "Missing!", "Missing!A1", "SUM(Missing!A1,1)", "#REF!", "'", '"']);
  });
});

/** How many whitespace checks `run` makes: each one trims a token's text. */
function trimsDuring(run: () => void): number {
  const original = String.prototype.trim;
  const counted = { calls: 0 };
  String.prototype.trim = function trimCounted(this: string): string {
    counted.calls += 1;
    return original.call(this);
  };
  try {
    run();
  } finally {
    String.prototype.trim = original;
  }
  return counted.calls;
}

describe("withCaughtMissingCellsAsErrors over long formulas", () => {
  it("checks the spaces beside a misplaced SUM once, however many catches it holds", () => {
    const CATCHES = 256;
    const CHECKS_PER_TOKEN = 8;
    const catches = Array.from({ length: CATCHES }, () => "IFERROR(Missing!A1,1)").join(",");
    const misplaced = `1${" ".repeat(CATCHES)}SUM(${catches})${" ".repeat(CATCHES)}1`;
    assert.ok(trimsDuring(() => read(misplaced)) <= CHECKS_PER_TOKEN * CATCHES);
  });

  it("reads deep and wide formulas without overflowing", () => {
    const DEPTH = 10_000;
    const deep = `${"SUM(".repeat(DEPTH)}IFERROR(Missing!A1,1)${")".repeat(DEPTH)}`;
    assert.equal(read(deep), deep.replace("Missing!A1", "#REF!"));
    const wide = Array.from({ length: DEPTH }, () => "IFERROR(Missing!A1,1)").join("+");
    assert.equal(read(wide), wide.replaceAll("Missing!A1", "#REF!"));
    const SHARED = 8_000;
    const both = `${"SUM(".repeat(SHARED)}${Array.from({ length: SHARED }, () => "IFERROR(Missing!A1,1)").join(",")}${")".repeat(SHARED)}`;
    assert.equal(read(both), both.replaceAll("Missing!A1", "#REF!"));
  });

  it("reads long runs of spaces once each, beside a misplaced SUM too", () => {
    const run = " ".repeat(200_000);
    assert.equal(read(`IFERROR(Missing!A1,1)${run}+RAND()`), `IFERROR(#REF!,1)${run}+RAND()`);
    const between = `IFERROR(Missing!A1,1)+A1${run}B1`;
    assert.equal(read(between), between);
    const CATCHES = 40_000;
    const catches = Array.from({ length: CATCHES }, () => "IFERROR(Missing!A1,1)").join(",");
    const misplaced = `1${" ".repeat(CATCHES)}SUM(${catches})${" ".repeat(CATCHES)}1`;
    assert.equal(read(misplaced), misplaced);
  });
});

describe("withCaughtMissingCellsAsErrors over generated formulas", () => {
  const CELLS = ["Missing!A1", "'Gone'!B2", "S!A1", "Missing!A1:A2", "(Missing!A1)"];
  const LEAVES = ["1", "A2", "RAND()", "IF(TRUE,1,2)", "Missing!B1", "S!A1:A2", "{1;2}", "LEN(1)"];
  const JOINS = ["+", ",", ":", " ", "&", "*", "^", ">"];
  const SAMPLES = 2000;
  const MAX_UNITS = 4;

  const unitOf = (random: () => number): string =>
    random() < 0.6 ? `${random() < 0.3 ? "iferror" : "IFERROR"}(${pick(random, CELLS)},${pick(random, LEAVES)})` : pick(random, LEAVES);
  const formulaOf = (random: () => number): { formula: string; units: string[] } => {
    const units = Array.from({ length: 1 + Math.floor(random() * MAX_UNITS) }, () => unitOf(random));
    const joined = units.reduce((text, unit) => `${text}${pick(random, JOINS)}${unit}`);
    return { formula: random() < 0.5 ? `SUM(${joined})` : joined, units };
  };
  const atRangeEnd = (formula: string, units: readonly string[]): boolean =>
    units.some((unit) => /^iferror/i.test(unit) && (formula.includes(`${unit}:`) || formula.includes(`:${unit}`)));

  it("reads only every IFERROR's missing cell as #REF!, or nothing, and reads its own answer as written", () => {
    const random = seededRandom(Number(process.env["CAUGHT_CELLS_SEED"] ?? 870));
    const changed = Array.from({ length: SAMPLES }).filter(() => {
      const { formula, units } = formulaOf(random);
      const answer = read(formula);
      assert.equal(read(answer), answer, formula);
      if (answer === formula) return false;
      assert.doesNotMatch(formula, /IF\(|Missing!B1|S!|[{&>]|LEN/, formula);
      assert.ok(!atRangeEnd(formula, units), formula);
      assert.equal(answer.match(/#REF!/g)?.length, formula.match(/IFERROR\(/gi)?.length, formula);
      assert.equal(
        formula.replace(/IFERROR\((?:Missing!A1|'Gone'!B2),/gi, (call) => call.replace(/\(.*,/, "(#REF!,")),
        answer,
        formula,
      );
      return true;
    });
    assert.ok(changed.length > 0, "some formulas are read");
  });
});
