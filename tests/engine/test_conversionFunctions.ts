// EPOCHTODATE and the TO_ functions, from Google Sheets:
// EPOCHTODATE https://support.google.com/docs/answer/13193461, TO_DATE 3094239, TO_DOLLARS 3094241,
// TO_PERCENT 3094284, TO_PURE_NUMBER 3094243, TO_TEXT 3094285.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { epochSerial, shiftedWholePart } from "../../src/engine/functions/conversion-math.ts";
import { dateFormat, impliedFormatOf, shownFormatOf } from "../../src/engine/impliedFormat.ts";
import { displayFormatOf } from "../../src/engine/cellFormatting.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

// The epoch's serial, 1970-01-01.
const EPOCH = 25569;

describe("epochSerial", () => {
  it("reads seconds, milliseconds and microseconds from the epoch", () => {
    assert.equal(epochSerial(0, 1), EPOCH);
    assert.equal(epochSerial(86_400, 1), EPOCH + 1);
    assert.equal(epochSerial(86_400_000, 2), EPOCH + 1);
    assert.equal(epochSerial(86_400_000_000, 3), EPOCH + 1);
  });

  it("drops fractional milliseconds", () => {
    assert.equal(epochSerial(1999, 3), EPOCH + 1 / 86_400_000);
    assert.equal(epochSerial(1.0019, 1), EPOCH + 1001 / 86_400_000);
    assert.equal(epochSerial(1.001, 1), EPOCH + 1001 / 86_400_000);
    assert.equal(epochSerial(1.00099999999999, 1), EPOCH + 1000 / 86_400_000);
    assert.equal(epochSerial(123456789012345.6, 2), EPOCH + 123456789012345 / 86_400_000);
  });

  it("is #NUM! for a negative timestamp or another unit", () => {
    assert.equal(epochSerial(-1, 1), NUM_ERROR);
    assert.equal(epochSerial(1, 0), NUM_ERROR);
    assert.equal(epochSerial(1, 4), NUM_ERROR);
    assert.equal(epochSerial(1, 1.5), NUM_ERROR);
    assert.equal(epochSerial(Number.POSITIVE_INFINITY, 1), NUM_ERROR);
  });
});

describe("impliedFormatOf", () => {
  it("is the format a TO_ function or EPOCHTODATE leads the formula with", () => {
    assert.equal(impliedFormatOf("TO_DOLLARS(A1)", false), "$#,##0.00");
    assert.equal(impliedFormatOf("-to_percent(A1)*2", false), "0.00%");
    assert.equal(impliedFormatOf("(TO_DATE(A1))", true), "DD/MM/YYYY");
    assert.equal(impliedFormatOf("EPOCHTODATE(A1)", false), "M/D/YYYY H:MM:SS");
  });

  it("is null for any other formula", () => {
    ["SUM(A1)", "A1+TO_DOLLARS(1)", "TO_PURE_NUMBER(A1)", "TO_TEXT(A1)", "DATE(2024,1,1)", "", '"TO_DOLLARS(1)"'].forEach((body) =>
      assert.equal(impliedFormatOf(body, false), null, body),
    );
  });

  it("shownFormatOf adds a date function's date", () => {
    assert.equal(shownFormatOf("DATE(2024,1,10)", false), dateFormat(false));
    assert.equal(shownFormatOf("TO_DOLLARS(1)", false), "$#,##0.00");
    assert.equal(shownFormatOf("SUM(1)", false), null);
  });
});

/** What each formula of the first row shows, with `rest` as the rows below it. */
function shown(formulas: string[], rest: { v: StoredCellValue; f?: string }[][] = []): CellValue[] {
  const data = [formulas.map((v) => ({ v })), ...rest];
  return new SpreadsheetEngine().calculate({ name: "S", data }).data[0] ?? [];
}

describe("shiftedWholePart", () => {
  it("moves the decimal point of the number as written, then drops the fraction", () => {
    assert.equal(shiftedWholePart(1.001, 3), 1001);
    assert.equal(shiftedWholePart(1999, -3), 1);
    assert.equal(shiftedWholePart(123456789012345.6, 0), 123456789012345);
    assert.equal(shiftedWholePart(1e21, 3), 1e24);
  });

  it("is 0 for zero, or a number the shift leaves below 1", () => {
    assert.equal(shiftedWholePart(0, 3), 0);
    assert.equal(shiftedWholePart(5e-7, 3), 0);
    assert.equal(shiftedWholePart(999, -3), 0);
  });

  it("matches moving the digits of a written decimal, for generated decimals", () => {
    const seed = Number(process.env["SHIFTED_WHOLE_PART_SEED"] ?? Date.now() % 1_000_000);
    const random = seededRandom(seed);
    Array.from({ length: 500 }).forEach(() => {
      const whole = String(Math.floor(random() * 10 ** Math.floor(random() * 12)));
      const fraction = String(Math.floor(random() * 10 ** Math.floor(1 + random() * 5)));
      const written = `${whole}.${fraction}`;
      if (String(Number(written)) !== written) return;
      assert.equal(shiftedWholePart(Number(written), 3), Number(whole + fraction.padEnd(3, "0").slice(0, 3)), `seed ${seed}: ${written}`);
    });
  });
});

describe("displayFormatOf", () => {
  const DATE_SERIAL = 45301;

  it("is the cell's own format first, then its formula's leading call, then the date", () => {
    assert.equal(displayFormatOf({ format: "0.0", formula: "=TO_DOLLARS(1)" }, DATE_SERIAL, true, false), "0.0");
    assert.equal(displayFormatOf({ format: "", formula: "=TO_PERCENT(1)" }, DATE_SERIAL, true, false), "0.00%");
    assert.equal(displayFormatOf({ format: "", formula: "=A1" }, DATE_SERIAL, true, true), dateFormat(true));
  });

  it("is null for a value, a formula that shows no date, or a number outside the date-serial window", () => {
    assert.equal(displayFormatOf({ format: "", formula: null }, DATE_SERIAL, true, false), null);
    assert.equal(displayFormatOf({ format: "", formula: "=A1" }, DATE_SERIAL, false, false), null);
    assert.equal(displayFormatOf({ format: "", formula: "=A1" }, 21283, true, false), null);
    assert.equal(displayFormatOf({ format: "", formula: "=A1" }, DATE_SERIAL + 0.5, true, false), null);
  });
});

describe("EPOCHTODATE", () => {
  it("shows Google's examples", () => {
    assert.deepEqual(
      shown([
        "=EPOCHTODATE(1655906568893,2)",
        "=EPOCHTODATE(1655906710,1)",
        "=EPOCHTODATE(0,2)",
        "=EPOCHTODATE(1584033897)",
        "=EPOCHTODATE(1656356678000410,3)",
      ]),
      ["6/22/2022 14:02:49", "6/22/2022 14:05:10", "1/1/1970 0:00:00", "3/12/2020 17:24:57", "6/27/2022 19:04:38"],
    );
  });

  it("is a serial to calculate with, and #NUM! for a negative timestamp or another unit", () => {
    assert.equal(formulaValue("=INT(EPOCHTODATE(0))"), EPOCH);
    assert.equal(formulaValue("=EPOCHTODATE(-1)"), "#NUM!");
    assert.equal(formulaValue("=EPOCHTODATE(1,4)"), "#NUM!");
    assert.equal(formulaValue("=EPOCHTODATE(0,1.5)"), "#NUM!");
    assert.equal(formulaValue('=EPOCHTODATE("x")'), "#VALUE!");
  });
});

describe("the TO_ functions", () => {
  it("show a number in their format and keep its value", () => {
    assert.deepEqual(shown(["=TO_DOLLARS(40826.43)", "=TO_PERCENT(0.40826)", "=TO_DATE(25405)", "=TO_DATE(40826.4375)"]), [
      "$40,826.43",
      "40.83%",
      "07/21/1969",
      "10/10/2011",
    ]);
    assert.equal(formulaValue("=TO_DOLLARS(40826.43)=40826.43"), true);
    assert.equal(formulaValue("=SUM(TO_PERCENT(0.5))"), 0.5);
    assert.deepEqual(shown(["=TO_DOLLARS(2)*3"]), ["$6.00"]);
  });

  it("answer anything that is not a number unchanged", () => {
    assert.deepEqual(shown(['=TO_DOLLARS("abc")', "=TO_PERCENT(TRUE)", '=TO_TEXT("x")', '=TO_PURE_NUMBER("5")', "=TO_DATE(#N/A)"]), [
      "abc",
      true,
      "x",
      "5",
      "#N/A",
    ]);
  });

  it("TO_PURE_NUMBER shows a date or a percentage as its plain number", () => {
    assert.deepEqual(shown(["=TO_PURE_NUMBER(A2)", "=TO_PURE_NUMBER(50%)", "=N(A2)"], [[{ v: "=DATE(2024,1,10)" }]]), [45301, 0.5, "01/10/2024"]);
  });

  it("TO_TEXT writes a number as it shows", () => {
    const rest = [[{ v: 0.25, f: "0.0%" }, { v: "=TO_DOLLARS(3)" }, { v: "=DATE(2024,1,10)" }, { v: 1234.5 }]];
    assert.deepEqual(shown(["=TO_TEXT(24)", "=TO_TEXT(A2)", "=TO_TEXT(B2)", "=TO_TEXT(C2)", "=TO_TEXT(D2)", "=TO_TEXT(TO_PERCENT(0.5))"], rest), [
      "24",
      "25.0%",
      "$3.00",
      "01/10/2024",
      "1234.5",
      "50.00%",
    ]);
  });

  it("TO_TEXT writes a spilled cell as it shows, in its anchor's format", () => {
    const rest = [
      [{ v: "=TO_PERCENT(D2:D3)" }, { v: "=SEQUENCE(2)", f: "0.0" }, { v: "" }, { v: 0.5 }],
      [{ v: "" }, { v: "" }, { v: "" }, { v: 1 }],
    ];
    assert.deepEqual(shown(["=TO_TEXT(A3)", "=TO_TEXT(B3)"], rest), ["100.00%", "2.0"]);
  });
});

describe("the TO_ functions", () => {
  it("TO_TEXT writes a cell that shows a date by its reference as that date", () => {
    const rest = [[{ v: 45301, f: "mm/dd/yyyy" }, { v: "=A2" }, { v: "=A2+1" }, { v: "=TO_PURE_NUMBER(A2)" }]];
    assert.deepEqual(shown(["=TO_TEXT(B2)", "=TO_TEXT(C2)", "=TO_TEXT(D2)"], rest), ["01/10/2024", "01/11/2024", "45301"]);
  });

  it("TO_TEXT of a cell is the text that cell shows, for generated sheets", () => {
    const seed = Number(process.env["TO_TEXT_SEED"] ?? Date.now() % 1_000_000);
    const random = seededRandom(seed);
    Array.from({ length: 40 }).forEach(() => {
      const row = generatedRow(random);
      const formulas = row.map((_, col) => `=TO_TEXT(${String.fromCharCode(65 + col)}2)`);
      const [answers = [], shownRow = []] = new SpreadsheetEngine().calculate({ name: "S", data: [formulas.map((v) => ({ v })), row] }).data;
      shownRow.forEach((cell, col) => {
        if (typeof cell === "number" || /^[\d$.,%/: -]+$/.test(String(cell)))
          assert.equal(answers[col], String(cell), `seed ${seed}: ${JSON.stringify(row)} col ${col}`);
      });
    });
  });

  it("go element by element over an array, each element in the format", () => {
    assert.deepEqual(spilledBeside("=TO_DOLLARS(A1:A2)", [[1], [2.5]]), [["$1.00"], ["$2.50"]]);
  });
});

const GENERATED_FORMATS = ["", "", "0.0", "0.0%", "mm/dd/yyyy", "$#,##0.00"];
const GENERATED_FORMULAS = [
  "=A2",
  "=A2+1",
  "=TO_DOLLARS(A2)",
  "=TO_PERCENT(B2)",
  "=TO_PURE_NUMBER(A2)",
  "=DATE(2024,1,10)",
  "=TO_DATE(A2)",
  "=B2*2",
  "=EPOCHTODATE(86400)",
];

/** A row of a number cell, in a generated format, followed by formulas reading it. */
function generatedRow(random: Random): { v: StoredCellValue; f?: string }[] {
  const format = pick(random, GENERATED_FORMATS);
  const first = { v: Math.round(random() * 50_000), ...(format === "" ? {} : { f: format }) };
  return [first, ...Array.from({ length: 4 }, () => ({ v: pick(random, GENERATED_FORMULAS) }))];
}
