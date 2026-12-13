// QUERY, as Google Sheets has it: the query language read, the data typed, each clause run, and
// properties against COUNTIF, SORT and SUMIF. Generated cases print their seed; rerun one with QUERY_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/index.ts";
import { parseQuery, dateSerial } from "../../src/engine/query/queryParse.ts";
import { tokenize, QueryFailure } from "../../src/engine/query/queryTokens.ts";
import { guessHeaderRows, majorityType, typedTable } from "../../src/engine/query/queryTable.ts";
import { compareValues, holds, patternOf } from "../../src/engine/query/queryConditions.ts";
import { runQuery } from "../../src/engine/query/queryRun.ts";
import { columnIds } from "../../src/engine/functions/query.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { answer, SALES } from "./salesTable.ts";
import { seededRandom } from "./seededRandom.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";

const fails = (run: () => unknown): void => assert.throws(run, QueryFailure);

describe("reading a query", () => {
  it("reads every clause, in Google's order", () => {
    const parsed = parseQuery("select A, sum(C) where B != 'x' group by A pivot D order by sum(C) desc, A limit 3 offset 1 label A 'Who'");
    assert.deepEqual(parsed.select, [
      { kind: "column", id: "A" },
      { kind: "aggregate", name: "sum", id: "C" },
    ]);
    assert.deepEqual(parsed.groupBy, [{ kind: "column", id: "A" }]);
    assert.deepEqual(parsed.pivot, [{ kind: "column", id: "D" }]);
    assert.deepEqual(parsed.orderBy, [
      { item: { kind: "aggregate", name: "sum", id: "C" }, descending: true },
      { item: { kind: "column", id: "A" }, descending: false },
    ]);
    assert.equal(parsed.limit, 3);
    assert.equal(parsed.offset, 1);
    assert.deepEqual(parsed.labels, [{ item: { kind: "column", id: "A" }, text: "Who" }]);
  });

  it("takes an id spelled like a word that is not reserved (IS, like), and a reserved one backquoted", () => {
    assert.deepEqual(parseQuery("select IS, like where IS is not null and like contains 'x'").select, [
      { kind: "column", id: "IS" },
      { kind: "column", id: "like" },
    ]);
    assert.deepEqual(parseQuery("select `by`").select, [{ kind: "column", id: "by" }]);
    fails(() => parseQuery("select by"));
  });

  it("takes keywords in any case, ids as written, an empty query as select *", () => {
    assert.deepEqual(parseQuery("SELECT `Col 1` WHERE x IS NOT NULL").select, [{ kind: "column", id: "Col 1" }]);
    assert.deepEqual(parseQuery(""), { select: "all", where: null, groupBy: [], pivot: [], orderBy: [], limit: null, offset: 0, labels: [], formats: [] });
  });

  it("reads conditions: and before or, not, brackets, literals of every kind", () => {
    const { where } = parseQuery("where A = 1 or B = 'x' and not (C < -2.5 or D = true) and E >= date '2024-02-29'");
    assert.equal(where?.kind, "or");
    assert.equal(where?.kind === "or" ? where.right.kind : "", "and");
    assert.deepEqual(parseQuery("where A starts with \"a\" and B ends with 'b'").where?.kind, "and");
    assert.equal(dateSerial("2024-02-29"), 45351);
    assert.deepEqual(["1900-02-28", "1900-02-29", "1900-03-01"].map(dateSerial), [59, 60, 61]);
    assert.deepEqual(parseQuery("where A <> 2").where, {
      kind: "compare",
      operator: "!=",
      left: { kind: "column", id: "A" },
      right: { kind: "literal", value: 2 },
    });
  });
});

describe("reading a query", () => {
  it("fails for anything malformed, out of order or not supported", () => {
    [
      "selec A",
      "select",
      "select A,",
      "select sum(A",
      "select A where",
      "where A >",
      "where A is",
      "where (A = 1",
      "order A",
      "limit -1",
      "limit 1.5",
      "limit x",
      "where A = 1 select A",
      "label A Who",
      "select A + 1",
      "select year(A)",
      "format A '0' label A 'x'",
      "select C format B '0'",
      "where A = date '2023-02-29'",
      "where A = date '1901-02-29'",
      "where A = date 5",
      "select A ;",
      "select 'A'",
      "select and",
      "where A matches '('",
    ].forEach((query) => fails(() => checkedRun(query)));
    fails(() => tokenize("select A # B"));
  });
});

/** `query` parsed and run over SALES with its letters, to see failures from either stage. */
function checkedRun(query: string): unknown {
  return runQuery(parseQuery(query), typedTable(SALES, ["A", "B", "C"], 1));
}

describe("the data", () => {
  it("gives a column the type most of its cells have; the others, blanks and errors are null", () => {
    assert.equal(majorityType([1, "a", 2, null]), "number");
    assert.equal(majorityType(["a", 1]), "number");
    assert.equal(majorityType([true, "a", "b"]), "string");
    assert.equal(majorityType([]), "number");
    const table = typedTable(
      [
        ["H", "K"],
        [1, "x"],
        ["two", "y"],
        [3, ""],
      ],
      ["A", "B"],
      1,
    );
    assert.deepEqual(table.columns, [
      { id: "A", header: "H", type: "number" },
      { id: "B", header: "K", type: "string" },
    ]);
    assert.deepEqual(table.rows, [
      [1, "x"],
      [null, "y"],
      [3, null],
    ]);
  });

  it("guesses a header row above data that is not all text", () => {
    assert.equal(guessHeaderRows(SALES), 1);
    assert.equal(guessHeaderRows(SALES.slice(1)), 0);
    assert.equal(guessHeaderRows([["a"], ["b"]]), 0);
    assert.equal(guessHeaderRows([["a"]]), 0);
    assert.equal(guessHeaderRows([]), 0);
  });

  it("joins several header rows with spaces", () => {
    assert.equal(
      typedTable(
        [
          ["Q1", "x"],
          ["Sales", ""],
          [1, 2],
        ],
        ["A", "B"],
        2,
      ).columns[0]?.header,
      "Q1 Sales",
    );
  });

  it("names columns by the range's letters, else Col1, Col2…", () => {
    assert.deepEqual(columnIds("B2:D9", 3), ["B", "C", "D"]);
    assert.deepEqual(columnIds("'My Sheet'!$Z1:AB2", 3), ["Z", "AA", "AB"]);
    assert.deepEqual(columnIds("C:D", 2), ["C", "D"]);
    assert.deepEqual(columnIds("{1,2}", 2), ["Col1", "Col2"]);
    assert.deepEqual(columnIds("SORT(A1:B2)", 2), ["Col1", "Col2"]);
  });
});

const rowReading = (values: Record<string, CellValue | null>) => (id: string) => {
  const value = values[id];
  return value === undefined || typeof value === "object" ? null : value;
};

const whereOf = (query: string) => parseQuery(`where ${query}`).where ?? assert.fail("no condition");

describe("conditions", () => {
  it("compares text by code unit, case and all", () => {
    assert.equal(holds(whereOf("A = 'East'"), rowReading({ A: "east" })), false);
    assert.equal(holds(whereOf("A < 'a'"), rowReading({ A: "Z" })), true);
    assert.ok(compareValues(null, 1) < 0 && compareValues(1, null) > 0 && compareValues(null, null) === 0);
  });

  it("treats a null side as unknown, as SQL does, so not does not keep it", () => {
    assert.equal(holds(whereOf("A > 1"), rowReading({ A: null })), false);
    assert.equal(holds(whereOf("not A > 1"), rowReading({ A: null })), false);
    assert.equal(holds(whereOf("A > 1 or B = 1"), rowReading({ A: null, B: 1 })), true);
    assert.equal(holds(whereOf("A is null"), rowReading({ A: null })), true);
    assert.equal(holds(whereOf("A is not null"), rowReading({ A: 0 })), true);
  });

  it("tests text: contains, starts with, ends with, like and matches over the whole text", () => {
    const text = rowReading({ A: "Hello world" });
    assert.equal(holds(whereOf("A contains 'lo w'"), text), true);
    assert.equal(holds(whereOf("A starts with 'Hell'"), text), true);
    assert.equal(holds(whereOf("A ends with 'World'"), text), false);
    assert.equal(holds(whereOf("A like 'H_llo%'"), text), true);
    assert.equal(holds(whereOf("A like 'world'"), text), false);
    assert.equal(holds(whereOf("A matches '.*o w.*'"), text), true);
    assert.equal(holds(whereOf("A matches 'o w'"), text), false);
    assert.equal(patternOf("like", "a.c").test("abc"), false);
  });
});

describe("QUERY", () => {
  it("selects and filters, with the header row", () => {
    assert.deepEqual(answer('=QUERY(A1:C6,"select A, C where C > 5")'), [
      ["Region", "Sales"],
      ["East", 10],
      ["West", 20],
      ["North", 7],
    ]);
    assert.deepEqual(answer("=QUERY(A1:C6,\"select B where A = 'West' and C < 10\")"), [["Rep"], ["Ann"]]);
  });

  it("groups in key order, aggregates, and orders by an aggregate", () => {
    assert.deepEqual(answer('=QUERY(A1:C6,"select A, sum(C), count(B) group by A order by sum(C) desc")'), [
      ["Region", "sum Sales", "count Rep"],
      ["West", 21, 2],
      ["East", 10, 1],
      ["North", 7, 1],
      ["east", 5, 1],
    ]);
    assert.deepEqual(answer('=QUERY(A1:C6,"select avg(C), max(A), min(C)")'), [
      ["avg Sales", "max Region", "min Sales"],
      [8.6, "east", 1],
    ]);
  });

  it("groups select * when every column is grouped", () => {
    assert.deepEqual(answer('=QUERY(A1:B6,"select * group by B, A",1)'), [
      ["Region", "Rep"],
      ["East", "Ann"],
      ["North", "Ann"],
      ["West", "Ann"],
      ["West", "Bob"],
      ["east", "Cy"],
    ]);
  });

  it("pivots: a column per value (per aggregate, then value), blank where a group has none", () => {
    assert.deepEqual(answer('=QUERY(A1:C6,"select B, sum(C) group by B pivot A")'), [
      ["Rep", "East", "North", "West", "east"],
      ["Ann", 10, 7, 1, ""],
      ["Bob", "", "", 20, ""],
      ["Cy", "", "", "", 5],
    ]);
    assert.deepEqual(answer('=QUERY(A1:C6,"select sum(C), count(C) pivot B")'), [
      ["Ann sum Sales", "Bob sum Sales", "Cy sum Sales", "Ann count Sales", "Bob count Sales", "Cy count Sales"],
      [18, 20, 5, 3, 1, 1],
    ]);
    assert.deepEqual(answer("=QUERY(A1:C6,\"select sum(C) pivot B label sum(C) 'Total'\")")[0], ["Ann Total", "Bob Total", "Cy Total"]);
  });
});

describe("QUERY", () => {
  it("orders, skips and limits; labels the header", () => {
    assert.deepEqual(answer("=QUERY(A1:C6,\"select A, C order by C desc limit 2 offset 1 label C 'Amount'\")"), [
      ["Region", "Amount"],
      ["East", 10],
      ["North", 7],
    ]);
    assert.deepEqual(answer("=QUERY(A1:C6,\"select C order by A, C label C ''\")"), [[10], [7], [1], [20], [5]]);
  });

  it("takes headers as given, guessed, or none", () => {
    assert.deepEqual(answer('=QUERY(A1:C6,"select A limit 1",0)'), [["Region"]]);
    assert.deepEqual(answer('=QUERY(A1:C6,"select A limit 1",-1)'), [["Region"], ["East"]]);
    assert.deepEqual(answer('=QUERY(A2:C6,"select C limit 1")'), [[10]]);
    assert.deepEqual(answer('=QUERY(A1:C6,"select A",-2)'), [["#VALUE!"]]);
  });

  it("reads an array or a calculated table by Col1, Col2…", () => {
    assert.equal(valueBelow([[""]], '=QUERY({1,2;3,4},"select Col2 where Col1 > 1")'), 4);
    assert.deepEqual(answer('=QUERY(SORT(A2:C6,3),"select Col1 limit 2")'), [["West"], ["east"]]);
  });

  it("is #N/A when nothing is left and there is no header, #VALUE! for a query it cannot run", () => {
    assert.deepEqual(answer('=QUERY(A1:C6,"select A where C > 100")'), [["Region"]]);
    assert.deepEqual(answer('=QUERY(A2:C6,"select A where C > 100")'), [["#N/A"]]);
    [
      "select A where C > 'x'",
      "select D",
      "select sum(A)",
      "select A, sum(C)",
      "select * group by A",
      "select A order by sum(C)",
      "select B, sum(C) group by B order by A",
      "select A, sum(C) group by A pivot A",
      "select B group by B pivot A",
      "select sum(C) pivot A, B",
      "select A label B 'x'",
    ].forEach((query) => assert.deepEqual(answer(`=QUERY(A1:C6,"${query}")`), [["#VALUE!"]], query));
    assert.deepEqual(answer("=QUERY(A1:C6,1)"), [["#VALUE!"]]);
  });

  it("tests a number or a logical as text, as Google turns it into text first", () => {
    assert.deepEqual(answer(`=QUERY(A1:C6,"select A where C contains '1'")`), [["Region"], ["East"], ["West"]]);
    assert.deepEqual(answer(`=QUERY(A1:C6,"select A where C starts with 2 or C like '_'")`), [["Region"], ["West"], ["east"], ["North"], ["West"]]);
    assert.deepEqual(answer("=QUERY(A1:C6,NA())"), [["#N/A"]]);
  });
});

const baseSeed = Number(process.env["QUERY_SEED"] ?? Date.now() % 1_000_000);
const KEYS = ["a", "b", "c", "B"];

/** A header row and `height` rows of a key, a number (sometimes blank) and a word. */
function generatedRows(random: () => number, height: number): StoredCellValue[][] {
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] ?? items[0] ?? assert.fail("empty");
  const rows = Array.from({ length: height }, (): StoredCellValue[] => [pick(KEYS), random() < 0.2 ? "" : Math.floor(random() * 21) - 10, pick(["x", "y"])]);
  return [["Key", "Num", "Word"], ...rows];
}

describe(`properties (seed ${baseSeed})`, () => {
  it("where keeps COUNTIF's rows; order by sorts a permutation; groups sum as SUMIF; offset and limit slice", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 60 }).forEach(() => {
      const rows = generatedRows(random, 2 + Math.floor(random() * 8));
      const last = rows.length;
      const k = Math.floor(random() * 11) - 5;
      const kept = answer(`=QUERY(A1:C${last},"select B where B > ${k}",1)`, rows);
      const counted = valueBelow(rows, `=COUNTIF(B2:B${last},">${k}")`);
      assert.equal(kept.length === 1 && kept[0]?.[0] === "#N/A" ? 0 : kept.length - 1, counted, `seed ${baseSeed} k ${k}`);
      const numbers = rows
        .slice(1)
        .map((row) => row[1])
        .filter((value) => typeof value === "number");
      const sorted = answer(`=QUERY(A1:C${last},"select B where B is not null order by B",1)`, rows)
        .slice(1)
        .map((row) => row[0]);
      assert.deepEqual(
        sorted,
        numbers.toSorted((a, b) => a - b),
        `seed ${baseSeed}`,
      );
      const sums = answer(`=QUERY(A1:C${last},"select A, sum(B) group by A",1)`, rows).slice(1);
      sums.forEach(([key, sum]) =>
        assert.equal(sum === "" ? 0 : sum, valueBelow(rows, `=SUMPRODUCT(EXACT(A2:A${last},"${key}")*B2:B${last})`), `seed ${baseSeed} ${key}`),
      );
      const [offset, limit] = [Math.floor(random() * 4), Math.floor(random() * 4)];
      const page = answer(`=QUERY(A1:C${last},"select C limit ${limit} offset ${offset}",1)`, rows).slice(1);
      assert.deepEqual(
        page.map((row) => row[0]),
        rows.slice(1 + offset, 1 + offset + limit).map((row) => row[2]),
        `seed ${baseSeed}`,
      );
    });
  });
});
