/**
 * QUERY(data, query, [headers]), as Google Sheets has it: a query in Google's Visualization API
 * Query Language over a table, answering a table that spills. The language is read and run in
 * ../query/; this reads the arguments and names the columns.
 */

import { columnToIndex, indexToColumn } from "../parser";
import { parseQuery } from "../query/queryParse";
import { runQuery, type QueryAnswer } from "../query/queryRun";
import { typedTable } from "../query/queryTable";
import { QueryFailure } from "../query/queryTokens";
import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSoleReference } from "../spillCandidate";
import { isSpreadsheetErrorValue, NA_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, FormulaValue } from "../types";
import { numberArg, tableArg } from "./table-args";
import { nowSerial } from "./date";

/** `headers` asks for a guess with this, as when it is left out. */
const GUESS_HEADERS = -1;

const FIRST_COLUMN = /^(?:.*!)?\$?([A-Za-z]+)/;

/** The ids of `width` columns: the sheet's letters when `data` is a reference, Col1, Col2… otherwise. */
export function columnIds(dataArg: string, width: number): string[] {
  const letters = isSoleReference(dataArg) ? FIRST_COLUMN.exec(dataArg.trim())?.[1] : undefined;
  const first = letters === undefined ? null : columnToIndex(letters.toUpperCase());
  return Array.from({ length: width }, (_, offset) => (first === null ? `Col${offset + 1}` : indexToColumn(first + offset)));
}

/** The number of header rows, or null to guess them. */
function headerRows(args: string[], context: FunctionContext): number | null | SpreadsheetError {
  if ((args[2]?.trim() ?? "") === "") return null;
  const count = numberArg(args, context, 2);
  if (isSpreadsheetErrorValue(count)) return count;
  const whole = Math.trunc(count);
  if (whole === GUESS_HEADERS) return null;
  return whole >= 0 ? whole : VALUE_ERROR;
}

/** The answer as cells, a header row above when any column has a header; #N/A when nothing is left. */
function answerTable(answer: QueryAnswer): FormulaValue {
  const rows = answer.rows.map((row) => row.map((value) => value ?? ""));
  const table = answer.header.some((text) => text !== "") ? [answer.header, ...rows] : rows;
  return table.length === 0 || (table[0]?.length ?? 0) === 0 ? NA_ERROR : table;
}

/** The data, a blank cell of a reference as "" (null to the query) rather than the 0 a formula reads. */
function dataCells(args: string[], context: FunctionContext): CellArray {
  const arg = requiredArg(context, args, 0);
  return isSoleReference(arg) && context.getRangeGrid ? context.getRangeGrid(arg.trim()) : tableArg(args, context, 0);
}

function answerQuery(args: string[], context: FunctionContext, queryText: string): FormulaValue {
  const headers = headerRows(args, context);
  if (isSpreadsheetErrorValue(headers)) return headers;
  const cells = dataCells(args, context);
  const ids = columnIds(requiredArg(context, args, 0), cells[0]?.length ?? 0);
  try {
    return answerTable(runQuery(parseQuery(queryText), typedTable(cells, ids, headers), nowSerial()));
  } catch (failure) {
    if (failure instanceof QueryFailure) return VALUE_ERROR;
    throw failure;
  }
}

const queryHandler: FunctionHandler = (args, context) => {
  const queryText = context.evaluateFormula(requiredArg(context, args, 1));
  if (isSpreadsheetErrorValue(queryText)) return queryText;
  return typeof queryText === "string" ? answerQuery(args, context, queryText) : VALUE_ERROR;
};

functionRegistry.register({
  name: "QUERY",
  handler: queryHandler,
  minArgs: 2,
  maxArgs: 3,
  category: "Lookup & Reference",
  spills: true,
  description:
    "Runs a query in Google's Query Language (select, where, group by, pivot, order by, limit, offset, label, format; arithmetic and scalar functions such as year(), month()) over a table, as Google Sheets' QUERY does; spills",
  examples: ['QUERY(A1:C100, "select A, sum(C) where B > 10 group by A order by sum(C) desc")', "QUERY(A1:D50, \"select * where D contains 'x' limit 5\", 1)"],
});
