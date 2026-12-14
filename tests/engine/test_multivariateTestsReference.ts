// MVNORM.DIST, MVT.DIST, HOTELLING.TEST, BOXM.TEST and MAUCHLY.TEST against scipy and pingouin themselves,
// over the data tests/tools/generate_multivariate_tests_reference.py drew. Numbers at a relative 1e-9
// (a reference of exactly 0 at an absolute 1e-9).

import assert from "node:assert/strict";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { closeToPandas, describeReference, isNumberList, pandasReference } from "./pandasReference.ts";

interface DensityCase {
  kind: "density";
  x: number[][];
  mean: number[];
  cov: number[][];
  df: number;
  normal: number[];
  student: number[];
}

interface HotellingCase {
  kind: "hotelling";
  mode: "zero" | "mu" | "paired" | "two";
  x: number[][];
  y: number[][] | null;
  answer: number[];
}

interface BoxMCase {
  kind: "boxm";
  data: number[][];
  groups: string[];
  answer: number[];
}

interface MauchlyCase {
  kind: "mauchly";
  data: number[][];
  answer: number[];
}

type MultivariateCase = DensityCase | HotellingCase | BoxMCase | MauchlyCase;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isMatrix = (value: unknown): value is number[][] => Array.isArray(value) && value.every(isNumberList);
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every((each) => typeof each === "string");
const HOTELLING_MODES: readonly HotellingCase["mode"][] = ["zero", "mu", "paired", "two"];
const isHotellingMode = (value: unknown): boolean => HOTELLING_MODES.some((mode) => mode === value);

const isCase = (value: unknown): value is MultivariateCase => {
  if (!isRecord(value) || !isNumberList(value["answer"] ?? value["normal"])) return false;
  const kind = value["kind"];
  if (kind === "density")
    return isMatrix(value["x"]) && isNumberList(value["mean"]) && isMatrix(value["cov"]) && typeof value["df"] === "number" && isNumberList(value["student"]);
  if (kind === "hotelling") return isMatrix(value["x"]) && (value["y"] === null || isMatrix(value["y"])) && isHotellingMode(value["mode"]);
  if (kind === "boxm") return isMatrix(value["data"]) && isTexts(value["groups"]);
  return kind === "mauchly" && isMatrix(value["data"]);
};

const reference = pandasReference("multivariate-tests-reference.json", isCase);
const casesOf = <Kind extends MultivariateCase["kind"]>(kind: Kind) => ({
  ...reference,
  cases: reference.cases.filter((each): each is Extract<MultivariateCase, { kind: Kind }> => each.kind === kind),
});

const LETTER_A = "A".charCodeAt(0);
const column = (at: number): string => String.fromCharCode(LETTER_A + at);
const block = (first: number, width: number, height: number): string => `${column(first)}1:${column(first + width - 1)}${height}`;
const arrayOf = (rows: readonly (readonly number[])[]): string => `{${rows.map((row) => row.join(",")).join(";")}}`;

/** Tables side by side from column A, shorter ones padded with blanks. */
const sideBySide = (...tables: (readonly (readonly StoredCellValue[])[])[]): StoredCellValue[][] => {
  const height = Math.max(...tables.map((table) => table.length));
  return Array.from({ length: height }, (_row, r) => tables.flatMap((table) => [...(table[r] ?? Array.from({ length: table[0]?.length ?? 0 }, () => ""))]));
};

/** Densities and tail p-values can be far below 1, so a nonzero reference is held to a relative tolerance. */
const RELATIVE_TOLERANCE = 1e-9;
const closeRelative = (cell: number, value: number): boolean =>
  value === 0 ? closeToPandas(cell, value) : Math.abs(cell - value) <= RELATIVE_TOLERANCE * Math.abs(value);
const assertNumbers = (actual: readonly (CellValue | undefined)[], expected: readonly number[]): void => {
  assert.equal(actual.length, expected.length);
  expected.forEach((value, at) => {
    const cell = actual[at];
    assert.ok(typeof cell === "number" && closeRelative(cell, value), `${at}: ${String(cell)} vs ${value}`);
  });
};

const values = (table: readonly (readonly CellValue[])[]): CellValue[] => {
  assert.ok(
    table.every((row) => row.length === 2),
    "two columns",
  );
  return table.map((row) => row[1]);
};

describeReference(
  "MVNORM.DIST and MVT.DIST against scipy",
  casesOf("density"),
  (each) => `${each.x.length} points in ${each.mean.length} dimensions`,
  (each) => {
    const args = `${arrayOf(each.x)},${arrayOf([each.mean])},${arrayOf(each.cov)}`;
    const [normal, student] = [spilledBeside(`=MVNORM.DIST(${args})`, [[0]]), spilledBeside(`=MVT.DIST(${args},${each.df})`, [[0]])];
    [normal, student].forEach((rows) =>
      assert.ok(
        rows.every((row) => row.length === 1),
        "one column",
      ),
    );
    assertNumbers(
      normal.map((row) => row[0]),
      each.normal,
    );
    assertNumbers(
      student.map((row) => row[0]),
      each.student,
    );
  },
);

/** HOTELLING.TEST's formula for a case laid out by `sideBySide(x, y)`. */
function hotellingFormula(each: HotellingCase): string {
  const width = each.x[0]?.length ?? 0;
  const x = block(0, width, each.x.length);
  if (each.mode === "zero" || !each.y) return `=HOTELLING.TEST(${x})`;
  const y = block(width, width, each.y.length);
  return each.mode === "paired" ? `=HOTELLING.TEST(${x},${y},TRUE)` : `=HOTELLING.TEST(${x},${y})`;
}

describeReference(
  "HOTELLING.TEST against pingouin's multivariate_ttest",
  casesOf("hotelling"),
  (each) => `${each.mode}, ${each.x.length} rows of ${each.x[0]?.length ?? 0}`,
  (each) => {
    const table = spilledBeside(hotellingFormula(each), sideBySide(each.x, each.y ?? []));
    assert.deepEqual(
      table.map((row) => row[0]),
      ["T2", "F", "df1", "df2", "pvalue"],
    );
    assertNumbers(values(table), each.answer);
  },
);

describeReference(
  "BOXM.TEST against pingouin's box_m",
  casesOf("boxm"),
  (each) => `${each.data.length} rows of ${each.data[0]?.length ?? 0} in ${new Set(each.groups).size} groups`,
  (each) => {
    const width = each.data[0]?.length ?? 0;
    const sheet = sideBySide(
      each.data,
      each.groups.map((group) => [group]),
    );
    const table = spilledBeside(`=BOXM.TEST(${block(0, width, each.data.length)},${block(width, 1, each.data.length)})`, sheet);
    assertNumbers(values(table), each.answer);
  },
);

describeReference(
  "MAUCHLY.TEST against pingouin's sphericity",
  casesOf("mauchly"),
  (each) => `${each.data.length} subjects, ${each.data[0]?.length ?? 0} conditions`,
  (each) => {
    const table = spilledBeside(`=MAUCHLY.TEST(${block(0, each.data[0]?.length ?? 0, each.data.length)})`, each.data);
    assert.deepEqual(
      table.map((row) => row[0]),
      ["W", "chisq", "df", "pvalue"],
    );
    assertNumbers(values(table), each.answer);
  },
);
