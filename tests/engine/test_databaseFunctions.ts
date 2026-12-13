// Database functions (#468): DSUM, DCOUNT, DGET and the rest, against Microsoft's examples, the
// criteria readings (OR across rows, AND across columns, a repeated label, begins-with text,
// computed criteria) and the error cases. The generated checks: one criteria row answers as
// SUMIFS / COUNTIFS / AVERAGEIFS do, and several rows as the union of each row's matches.
// Rerun with DATABASE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { shiftRelativeRows } from "../../src/engine/functions/criteriaShift.ts";
import { cellAt } from "./cellAccess.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

type Row = (string | number)[];

/** What each formula answers, written one a row below `rows` in column A. */
function answersBelow(rows: Row[], formulas: string[]): CellValue[] {
  const data = [...rows, ...formulas.map((formula) => [formula])].map((row) => row.map((v) => ({ v })));
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return formulas.map((_, index) => cellAt(sheet?.data ?? [], rows.length + index, 0));
}

const expectBelow = (rows: Row[], cases: readonly (readonly [string, CellValue])[]): void => {
  const answers = answersBelow(
    rows,
    cases.map(([formula]) => formula),
  );
  cases.forEach(([formula, expected], index) => assert.deepEqual(answers[index], expected, formula));
};

const CLOSE = 1e-9;
const assertClose = (actual: CellValue, expected: number, label: string): void =>
  assert.ok(typeof actual === "number" && Math.abs(actual - expected) < CLOSE * Math.max(1, Math.abs(expected)), `${label}: ${String(actual)} vs ${expected}`);

// Microsoft's example: criteria in A1:F3, the database in A5:E11.
const ORCHARD: Row[] = [
  ["Tree", "Height", "Age", "Yield", "Profit", "Height"],
  ['="=Apple"', ">10", "", "", "", "<16"],
  ['="=Pear"', "", "", "", "", ""],
  ["", "", "", "", "", ""],
  ["Tree", "Height", "Age", "Yield", "Profit"],
  ["Apple", 18, 20, 14, 105],
  ["Pear", 12, 12, 10, 96],
  ["Cherry", 13, 14, 9, 105],
  ["Apple", 14, 15, 10, 75],
  ["Pear", 9, 8, 8, 76.8],
  ["Apple", 8, 9, 6, 45],
];

describe("Microsoft's examples", () => {
  it("answer as documented", () => {
    expectBelow(ORCHARD, [
      ['=DCOUNT(A5:E11,"Age",A1:F2)', 1],
      ['=DCOUNTA(A5:E11,"Profit",A1:F2)', 1],
      ['=DMAX(A5:E11,"Profit",A1:A3)', 105],
      ['=DMIN(A5:E11,"Profit",A1:B2)', 75],
      ['=DSUM(A5:E11,"Profit",A1:A2)', 225],
      ['=DSUM(A5:E11,"Profit",A1:F2)', 75],
      ['=DPRODUCT(A5:E11,"Yield",A1:F3)', 800],
      ['=DAVERAGE(A5:E11,"Yield",A1:B2)', 12],
      ["=DAVERAGE(A5:E11,3,A5:E11)", 13],
      ['=DGET(A5:E11,"Yield",A1:A3)', "#NUM!"],
    ]);
  });

  it("spread: the Apple and Pear yields 14, 10, 6, 10 and 8", () => {
    const [stdev, stdevp, variance, variancep] = answersBelow(ORCHARD, [
      '=DSTDEV(A5:E11,"Yield",A1:A3)',
      '=DSTDEVP(A5:E11,"Yield",A1:A3)',
      '=DVAR(A5:E11,"Yield",A1:A3)',
      '=DVARP(A5:E11,"Yield",A1:A3)',
    ]);
    const squaredDeviations = 35.2;
    const count = 5;
    assertClose(stdev ?? "", Math.sqrt(squaredDeviations / (count - 1)), "DSTDEV");
    assertClose(stdevp ?? "", Math.sqrt(squaredDeviations / count), "DSTDEVP");
    assertClose(variance ?? "", squaredDeviations / (count - 1), "DVAR");
    assertClose(variancep ?? "", squaredDeviations / count, "DVARP");
  });
});

// The database in A1:C6; criteria to the right, from E1.
const FRUIT: Row[] = [
  ["Tree", "Height", "Profit", "", "Above", "Tree", "Tree2", "", "Height", "Height"],
  ["Apple", 18, 105, "", "=C2>AVERAGE($C$2:$C$6)", "App", "", "=B2<13", ">12", "<15"],
  ["Pear", 12, 96, "", "", "", "", "", "", ""],
  ["Cherry", 13, 105],
  ["Applesauce", 14, 75],
  ["pear", 9, 76.8],
];

describe("criteria", () => {
  it("text matches values that begin with it, without case; =text matches exactly", () => {
    expectBelow(FRUIT, [
      ['=DSUM(A1:C6,"Profit",F1:F2)', 180],
      ['=DSUM(A1:C6,"Profit",{"Tree";"=apple"})', 105],
      ['=DSUM(A1:C6,"Profit",{"Tree";"Pe*"})', 172.8],
      ['=DSUM(A1:C6,"Profit",{"Tree";"?ear"})', 172.8],
    ]);
  });

  it("a wildcard pattern is a beginning too; =pattern matches the whole value", () => {
    expectBelow(FRUIT, [
      ['=DSUM(A1:C6,"Profit",{"Tree";"?pple"})', 180],
      ['=DSUM(A1:C6,"Profit",{"Tree";"=?pple"})', 105],
      ['=DCOUNT(A1:C6,"Profit",{"Tree";"????"})', 5],
      ['=DCOUNT(A1:C6,"Profit",{"Tree";"=????"})', 2],
    ]);
  });

  it("a repeated label sets two conditions on one field; a comparison reads a number", () => {
    expectBelow(FRUIT, [
      ['=DSUM(A1:C6,"Profit",I1:J2)', 180],
      ['=DSUM(A1:C6,2,{"Height";">=13"})', 45],
      ['=DCOUNT(A1:C6,"Height",{"Height";13})', 1],
    ]);
  });

  it("rows are alternatives, and a blank row lets every record through", () => {
    expectBelow(FRUIT, [
      ['=DSUM(A1:C6,"Profit",{"Tree";"=Apple";"=Cherry"})', 210],
      ['=DSUM(A1:C6,"Profit",F1:F3)', 457.8],
      ['=DSUM(A1:C6,"Profit",G1:G2)', 457.8],
    ]);
  });

  it("a formula under a label that names no field is calculated for each record", () => {
    expectBelow(FRUIT, [
      ['=DSUM(A1:C6,"Profit",E1:E2)', 306],
      ['=DCOUNT(A1:C6,"Profit",H1:H2)', 2],
      ['=DSUM(A1:C6,"Profit",E1:F2)', 105],
    ]);
  });

  it("a computed criteria on another sheet reads that sheet's cells", () => {
    const data = FRUIT.map((row) => row.map((v) => ({ v })));
    const [, out] = new SpreadsheetEngine().calculateWorkbook([
      { name: "Data", data },
      { name: "Out", data: [[{ v: '=DSUM(Data!A1:C6,"Profit",Data!E1:E2)' }]] },
    ]);
    assert.equal(cellAt(out?.data ?? [], 0, 0), 306);
  });
});

describe("errors", () => {
  it("a field that names no column, or left out where a value is read, is #VALUE!", () => {
    expectBelow(FRUIT, [
      ['=DSUM(A1:C6,"Nope",F1:F2)', "#VALUE!"],
      ["=DSUM(A1:C6,0,F1:F2)", "#VALUE!"],
      ["=DSUM(A1:C6,4,F1:F2)", "#VALUE!"],
      ["=DSUM(A1:C6,,F1:F2)", "#VALUE!"],
      ["=DSUM(A1:C6,FALSE,F1:F2)", "#VALUE!"],
      ["=DSUM(A1:C6,TRUE,F1:F2)", 0],
      ['=DSUM(A1:C6,"profit",F1:F2)', 180],
      ["=DSUM(A1:C6,3.9,F1:F2)", 180],
      ['=DSUM(A1:C6,"Profit ",F1:F2)', "#VALUE!"],
    ]);
  });

  it("a label is matched as written, without case: a space makes it name no field", () => {
    expectBelow(FRUIT, [
      ['=DSUM(A1:C6,"Profit",{"TREE";"=Apple"})', 105],
      ['=DSUM(A1:C6,"Profit",{" Tree ";"=Apple"})', 0],
    ]);
  });

  it("DCOUNT and DCOUNTA with the field left out count the matching records", () => {
    expectBelow(FRUIT, [
      ["=DCOUNT(A1:C6,,F1:F2)", 2],
      ["=DCOUNTA(A1:C6,,F1:F2)", 2],
    ]);
  });

  it("DGET: #VALUE! when nothing matches, #NUM! when several do", () => {
    expectBelow(FRUIT, [
      ['=DGET(A1:C6,"Profit",{"Tree";"=Banana"})', "#VALUE!"],
      ['=DGET(A1:C6,"Profit",F1:F2)', "#NUM!"],
      ['=DGET(A1:C6,"Height",{"Tree";"=Cherry"})', 13],
    ]);
  });

  it("criteria without a row below the labels, and a database without records, are #VALUE!", () => {
    expectBelow(FRUIT, [
      ['=DSUM(A1:C6,"Profit",F1:F1)', "#VALUE!"],
      ['=DSUM(A1:C1,"Profit",F1:F2)', "#VALUE!"],
    ]);
  });
});

describe("errors", () => {
  it("an error in the field of a matching record is the answer; DCOUNT skips it", () => {
    const rows: Row[] = [
      ["Name", "Value"],
      ["a", 1],
      ["b", "=1/0"],
      ["", ""],
      ["Name", ""],
      ['="=b"', ""],
    ];
    expectBelow(rows, [
      ['=DSUM(A1:B3,"Value",A5:A6)', "#DIV/0!"],
      ['=DCOUNT(A1:B3,"Value",A5:A6)', 0],
      ['=DCOUNTA(A1:B3,"Value",A5:A6)', 1],
      ['=DSUM(A1:B3,"Value",{"Name";"=a"})', 1],
    ]);
  });

  it("DAVERAGE over nothing is #DIV/0!; DMAX, DMIN and DPRODUCT are 0", () => {
    const none = '{"Tree";"=Banana"}';
    expectBelow(FRUIT, [
      [`=DAVERAGE(A1:C6,"Profit",${none})`, "#DIV/0!"],
      [`=DMAX(A1:C6,"Profit",${none})`, 0],
      [`=DMIN(A1:C6,"Profit",${none})`, 0],
      [`=DPRODUCT(A1:C6,"Profit",${none})`, 0],
      [`=DSTDEV(A1:C6,"Profit",${none})`, "#DIV/0!"],
    ]);
  });
});

describe("shiftRelativeRows", () => {
  it("moves relative rows, keeps anchored ones, strings and function names, and names the sheet", () => {
    assert.equal(shiftRelativeRows("C2>AVERAGE($C$2:$C$6)", 3, ""), "C5>AVERAGE($C$2:$C$6)");
    assert.equal(shiftRelativeRows('LOG10(B2)&"A1"&C$2', 1, ""), 'LOG10(B3)&"A1"&C$2');
    assert.equal(shiftRelativeRows("C2>AVERAGE($C$2:$C$6)", 1, "Data!"), "Data!C3>AVERAGE(Data!$C$2:$C$6)");
    assert.equal(shiftRelativeRows("Other!B2+1E5", 2, "Data!"), "Other!B4+1E5");
  });
});

// The generated database: a name column and two number columns, the second with some blanks.
const NAMES = ["ant", "bee", "cat", "Ant"];
const SIZE_LIMIT = 10;
const RECORDS = 8;
const LAST_ROW = RECORDS + 1;
const baseSeed = Number(process.env["DATABASE_SEED"] ?? Date.now() % 1_000_000);

function generatedRecords(random: Random): Row[] {
  return Array.from({ length: RECORDS }, () => [
    pick(random, NAMES),
    Math.floor(random() * SIZE_LIMIT),
    random() < 0.2 ? "" : Math.floor(random() * SIZE_LIMIT),
  ]);
}

const numberCondition = (random: Random): string => `${pick(random, ["=", ">", "<", ">=", "<>"])}${Math.floor(random() * SIZE_LIMIT)}`;

describe(`database functions agree with the IFS family (seed ${baseSeed})`, () => {
  it("one criteria row answers as SUMIFS, COUNTIFS and AVERAGEIFS", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 40 }).forEach(() => {
      const [name, size] = [`=${pick(random, NAMES)}`, numberCondition(random)];
      const rows: Row[] = [["Name", "Size", "Value"], ...generatedRecords(random)];
      const criteria = `{"Name","Size";"${name}","${size}"}`;
      const ifs = `A2:A${LAST_ROW},"${name}",B2:B${LAST_ROW},"${size}"`;
      const [dsum, sumifs, dcount, countifs, daverage, averageifs] = answersBelow(rows, [
        `=DSUM(A1:C${LAST_ROW},"Value",${criteria})`,
        `=SUMIFS(C2:C${LAST_ROW},${ifs})`,
        `=DCOUNT(A1:C${LAST_ROW},"Size",${criteria})`,
        `=COUNTIFS(${ifs})`,
        `=DAVERAGE(A1:C${LAST_ROW},"Value",${criteria})`,
        `=AVERAGEIFS(C2:C${LAST_ROW},${ifs})`,
      ]);
      const label = `seed ${baseSeed}: ${criteria} over ${JSON.stringify(rows)}`;
      assert.deepEqual([dsum, dcount, daverage], [sumifs, countifs, averageifs], label);
    });
  });

  it("several criteria rows answer as the union of each row's matches", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: 40 }).forEach(() => {
      const [first, second] = [Math.floor(random() * SIZE_LIMIT), Math.floor(random() * SIZE_LIMIT)];
      const records = generatedRecords(random);
      const [dsum] = answersBelow([["Name", "Size", "Value"], ...records], [`=DSUM(A1:C${LAST_ROW},"Value",{"Size","Value";">${first}","";"","<${second}"})`]);
      const matches = ([, size, value]: Row): boolean => Number(size) > first || (typeof value === "number" && value < second);
      const expected = records.filter(matches).reduce((total, [, , value]) => total + (typeof value === "number" ? value : 0), 0);
      assert.equal(dsum, expected, `seed ${baseSeed + 1}: >${first} or <${second} over ${JSON.stringify(records)}`);
    });
  });
});
