// QUERY's expressions, as Google's Query Language reference has them: + - * / (null for a null side or a division
// by zero), the scalar functions (month() 0-based, quarter() 1-based, dayOfWeek() 1 for Sunday, dateDiff() of the
// date parts) and the format clause. The date functions are checked against JavaScript's own calendar over
// generated serials; rerun one with QUERY_EXPRESSIONS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseQuery } from "../../src/engine/query/queryParse.ts";
import { runQuery } from "../../src/engine/query/queryRun.ts";
import { typedTable } from "../../src/engine/query/queryTable.ts";
import { QueryFailure } from "../../src/engine/query/queryTokens.ts";
import { scalar, type ScalarName } from "../../src/engine/query/queryExpressions.ts";
import { forTrials } from "./seededRandom.ts";
import { answer } from "./salesTable.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";

// Serials of 2025-01-15, 2025-02-10 12:30:15.250, 2025-02-20, 2025-03-05 and 2025-03-15.
const DATED: StoredCellValue[][] = [
  ["Region", "Prod", "Sales", "Date"],
  ["E", "a", 10, 45672],
  ["W", "b", 20, 45698 + (12 * 3600 + 30 * 60 + 15.25) / 86_400],
  ["E", "b", 30, 45708],
  ["N", "a", 40, 45721],
  ["W", "a", "", 45731],
];
const NOW = 45999.5;

/** `query` run over DATED with its letters, now() at NOW: the header row, then the rows. */
const run = (query: string): unknown[][] => {
  const result = runQuery(parseQuery(query), typedTable(DATED, ["A", "B", "C", "D"], 1), NOW);
  return [result.header, ...result.rows];
};

const fails = (query: string): void => assert.throws(() => run(query), QueryFailure, query);

describe("reading expressions", () => {
  it("puts * and / before + and -, each left to right, brackets first", () => {
    assert.deepEqual(parseQuery("select C+2*3").select, [
      {
        kind: "arithmetic",
        operator: "+",
        left: { kind: "column", id: "C" },
        right: { kind: "arithmetic", operator: "*", left: { kind: "literal", value: 2 }, right: { kind: "literal", value: 3 } },
      },
    ]);
    assert.deepEqual(run("select C-2-3, (C-2)*3, C/4/5 limit 1").slice(1), [[5, 24, 0.5]]);
  });

  it("reads a bracket as a condition when it holds one, else as an expression", () => {
    assert.deepEqual(run("select A where (C + 1) > 25 and (A = 'E' or A = 'N')").slice(1), [["E"], ["N"]]);
    assert.deepEqual(run("select A where not (C*2 < 50)").slice(1), [["E"], ["N"]]);
  });

  it("refuses a wrong arity, an aggregation where or in group by, a lone literal and types a function does not take", () => {
    [
      "select year(D, D)",
      "select now(D)",
      "select dateDiff(D)",
      "select A where sum(C) > 1",
      "select sum(C) group by sum(C)",
      "select 1",
      "select A + 1",
      "select upper(C)",
      "select year(A)",
      "select foo(C)",
      "select C*",
      "select (C",
      "select C format C 5",
      "select C format A '0'",
    ].forEach(fails);
  });
});

describe("running expressions", () => {
  it("computes per row, null for a null side or a division by zero, with Google's operator headers", () => {
    assert.deepEqual(run("select A, C*2, C/0, C-C"), [
      ["Region", "product(Sales, 2)", "quotient(Sales, 0)", "difference(Sales, Sales)"],
      ["E", 20, null, 0],
      ["W", 40, null, 0],
      ["E", 60, null, 0],
      ["N", 80, null, 0],
      ["W", null, null, null],
    ]);
  });

  it("groups by a scalar function and reads arithmetic over aggregations, keys and labels", () => {
    assert.deepEqual(run("select year(D), month(D)+1, sum(C) group by year(D), month(D)+1 label month(D)+1 'month'"), [
      ["year(Date)", "month", "sum Sales"],
      [2025, 1, 10],
      [2025, 2, 50],
      [2025, 3, 40],
    ]);
    assert.deepEqual(run("select A, sum(C)/count(C) group by A order by sum(C)/count(C) desc"), [
      ["Region", "quotient(sum Sales, count Sales)"],
      ["N", 40],
      ["E", 20],
      ["W", 20],
    ]);
  });

  it("refuses an item a grouped query cannot read", () => {
    ["select C, sum(C) group by A", "select year(D), sum(C) group by month(D)", "select A, sum(C) group by A order by C"].forEach(fails);
  });

  it("pivots by a scalar function", () => {
    assert.deepEqual(run("select A, sum(C) group by A pivot month(D)"), [
      ["Region", "0", "1", "2"],
      ["E", 10, 30, null],
      ["N", null, null, 40],
      ["W", null, 20, null],
    ]);
  });

  it("reads dates and times: 0-based month, 1-based quarter, Sunday as 1, the date parts of dateDiff", () => {
    assert.deepEqual(run("select month(D), quarter(D), dayOfWeek(D), day(D), hour(D), minute(D), second(D), millisecond(D) where B = 'b' and A = 'W'"), [
      ["month(Date)", "quarter(Date)", "dayOfWeek(Date)", "day(Date)", "hour(Date)", "minute(Date)", "second(Date)", "millisecond(Date)"],
      [1, 1, 2, 10, 12, 30, 15, 250],
    ]);
    assert.deepEqual(run("select dateDiff(D, date '2025-01-01'), toDate(D), dateDiff(now(), D) where A = 'W'").slice(1), [
      [40, 45698, 301],
      [73, 45731, 268],
    ]);
  });
});

describe("running expressions", () => {
  it("filters on a scalar function and changes text case", () => {
    assert.deepEqual(run("select upper(B), lower(A) where month(D) = 2"), [
      ["upper(Prod)", "lower(Region)"],
      ["A", "n"],
      ["A", "w"],
    ]);
  });

  it("keeps the values of a formatted column, and a format for each named column", () => {
    assert.deepEqual(run("select A, C format C '#,##0.00'"), run("select A, C"));
    assert.deepEqual(parseQuery("select C, D format C '0.0', D 'yyyy-MM-dd'").formats, [
      { item: { kind: "column", id: "C" }, text: "0.0" },
      { item: { kind: "column", id: "D" }, text: "yyyy-MM-dd" },
    ]);
  });

  it("answers through the QUERY function, the example of the issue included", () => {
    assert.deepEqual(answer(`=QUERY(A1:D6, "select year(D), month(D)+1, sum(C) group by year(D), month(D)+1 label month(D)+1 'month'", 1)`, DATED), [
      ["year(Date)", "month", "sum Sales"],
      [2025, 1, 10],
      [2025, 2, 50],
      [2025, 3, 40],
    ]);
    assert.deepEqual(answer(`=QUERY(A1:D6, "select A, C*2 where C > 100", 1)`, DATED), [["Region", "product(Sales, 2)"]]);
    assert.deepEqual(answer(`=QUERY(A1:D6, "select upper(C)", 1)`, DATED), [["#VALUE!"]]);
  });
});

describe("the scalar functions on their own", () => {
  it("give null for a null argument or a date before the calendar", () => {
    (["year", "month", "quarter", "dayOfWeek", "hour", "toDate"] satisfies ScalarName[]).forEach((name) => {
      assert.equal(scalar(name, [null], NOW), null);
      if (name !== "toDate") assert.equal(scalar(name, [-1], NOW), null);
    });
    assert.equal(scalar("now", [], NOW), NOW);
    assert.equal(scalar("upper", [null], NOW), null);
    assert.equal(scalar("dateDiff", [null, 1], NOW), null);
  });
});

const SEED = Number(process.env["QUERY_EXPRESSIONS_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 500;
const MS_PER_DAY = 86_400_000;
// 1900-03-01, where Excel's serials and the real calendar agree; and a serial in 2199.
const FIRST_REAL_SERIAL = 61;
const LAST_SERIAL = 109_573;
// Serial 0 is 1899-12-30 in the real calendar for every serial from 61 on.
const SERIAL_EPOCH_MS = Date.UTC(1899, 11, 30);
const MONTHS_PER_QUARTER = 3;

const DATE_PARTS = ["year", "month", "day", "quarter", "dayOfWeek"] as const satisfies readonly ScalarName[];

describe(`date functions against JavaScript's calendar (seed ${SEED})`, () => {
  it("year, month, day, quarter and dayOfWeek agree on generated serials", () => {
    forTrials(SEED, TRIALS, (random) => {
      const day = FIRST_REAL_SERIAL + Math.floor(random() * (LAST_SERIAL - FIRST_REAL_SERIAL));
      const date = new Date(SERIAL_EPOCH_MS + day * MS_PER_DAY);
      const expected = [
        date.getUTCFullYear(),
        date.getUTCMonth(),
        date.getUTCDate(),
        Math.floor(date.getUTCMonth() / MONTHS_PER_QUARTER) + 1,
        date.getUTCDay() + 1,
      ];
      const fraction = random();
      assert.deepEqual(
        DATE_PARTS.map((name) => scalar(name, [day + fraction], NOW)),
        expected,
        `seed ${SEED}: serial ${day + fraction}`,
      );
    });
  });
});

const KEYS = ["a", "b", "c"];
const MAX_ROWS = 8;
const BLANK_SHARE = 0.2;

describe(`expressions against the clauses they spell (seed ${SEED})`, () => {
  it("sum/count equals avg in each group, B*1+0 equals B, and a where on an expression keeps the same rows", () => {
    forTrials(SEED, TRIALS, (random) => {
      const rows: StoredCellValue[][] = Array.from({ length: 1 + Math.floor(random() * MAX_ROWS) }, () => [
        KEYS[Math.floor(random() * KEYS.length)] ?? "a",
        random() < BLANK_SHARE ? "" : Math.floor(random() * 21) - 10,
      ]);
      const table = typedTable([["Key", "Num"], ...rows], ["A", "B"], 1);
      const body = (query: string): unknown[][] => runQuery(parseQuery(query), table, NOW).rows;
      assert.deepEqual(body("select A, sum(B)/count(B) group by A"), body("select A, avg(B) group by A"), `seed ${SEED}`);
      assert.deepEqual(body("select B*1+0"), body("select B"), `seed ${SEED}`);
      assert.deepEqual(body("select A where B*2 > 4"), body("select A where B > 2"), `seed ${SEED}`);
    });
  });
});
