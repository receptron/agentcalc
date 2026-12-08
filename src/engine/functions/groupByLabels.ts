/**
 * The labels GROUPBY and PIVOTBY make up, as Mac ja-JP Excel writes them (Win ja-JP agrees). en-US writes
 * `Total`, `Grand Total`, `Row Field 1`, `Column Field 1` and `Value 1`; the engine has one locale and
 * follows ja-JP, as it does for DOLLAR and TRIM.
 */
import type { CellValue } from "../types";
import { bareName } from "../nameBinding";

/** The total row's or column's label when it is the only total. */
export const TOTAL_LABEL = "合計";
/** The label of a total laid out beside subtotals. */
export const GRAND_TOTAL_LABEL = "総計";

export type FieldKind = "row" | "column" | "value";

const FIELD_NAME: Readonly<Record<FieldKind, string>> = { row: "行フィールド", column: "列フィールド", value: "値" };

/** The made-up headers of `count` fields (field_headers 2): the kind's name, a half-width space, 1, 2, …. */
export const generatedFieldNames = (kind: FieldKind, count: number): CellValue[] =>
  Array.from({ length: count }, (_, index) => `${FIELD_NAME[kind]} ${index + 1}`);

/** What a function without a label in a vector of functions is labelled: its name in capitals, a LAMBDA `LAMBDA`. */
export const functionLabel = (text: string): string => bareName(text)?.toUpperCase() ?? LAMBDA_LABEL;

const LAMBDA_LABEL = "LAMBDA";
