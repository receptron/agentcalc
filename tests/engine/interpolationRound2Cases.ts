// The cases tests/tools/generate_interpolation_round2_reference.py drew from scipy and scikit-learn, and the
// formula each is asked as: data written as array constants, the answer spilled beside an empty sheet.

import { referenceCases } from "./referenceFixture.ts";

export interface RoundTwoCase {
  kind: "SPLINE" | "SMOOTHSPLINE" | "ISOTONIC" | "GRIDDATA" | "RBF";
  method?: string;
  lam?: number;
  /** For SMOOTHSPLINE without lam: the lam scipy's GCV chose, and its score there. */
  gcvLam?: number;
  gcvScore?: number;
  smoothing?: number;
  increasing?: boolean;
  knownX?: number[];
  knownY?: number[];
  x?: number[];
  points?: number[][];
  values?: number[];
  xi?: number[][];
  /** null where scipy answers NaN. */
  expected: (number | null)[];
}

const KINDS = new Set(["SPLINE", "SMOOTHSPLINE", "ISOTONIC", "GRIDDATA", "RBF"]);

const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((each) => typeof each === "number");
const isOptional = (value: unknown, check: (each: unknown) => boolean): boolean => value === undefined || check(value);

function isRoundTwoCase(value: unknown): value is RoundTwoCase {
  if (typeof value !== "object" || value === null) return false;
  const field = (name: string): unknown => Reflect.get(value, name);
  const expected = field("expected");
  const tables = ["points", "xi"].every((name) => isOptional(field(name), (each) => Array.isArray(each) && each.every(isNumbers)));
  const lists = ["knownX", "knownY", "x", "values"].every((name) => isOptional(field(name), isNumbers));
  const typed = KINDS.has(String(field("kind"))) && Array.isArray(expected) && expected.every((each) => each === null || typeof each === "number");
  return typed && tables && lists;
}

export const roundTwoCases = (): RoundTwoCase[] => referenceCases("interpolation-round2-reference.json", isRoundTwoCase);

const column = (values: readonly number[]): string => `{${values.join(";")}}`;
const table = (rows: readonly (readonly number[])[]): string => `{${rows.map((row) => row.join(",")).join(";")}}`;

/** The formula a case is asked as. */
export function caseFormula(each: RoundTwoCase): string {
  const [knownX, knownY, x] = [column(each.knownX ?? []), column(each.knownY ?? []), column(each.x ?? [])];
  const [points, values, xi] = [table(each.points ?? []), column(each.values ?? []), table(each.xi ?? [])];
  switch (each.kind) {
    case "SPLINE":
      return `=SPLINE(${x},${knownX},${knownY},"${each.method ?? ""}")`;
    case "SMOOTHSPLINE":
      return `=SMOOTHSPLINE(${x},${knownX},${knownY}${each.lam === undefined ? "" : `,${each.lam}`})`;
    case "ISOTONIC":
      return `=ISOTONIC(${knownY},${knownX},${String(each.increasing ?? true).toUpperCase()})`;
    case "GRIDDATA":
      return `=GRIDDATA(${points},${values},${xi},"${each.method ?? ""}")`;
    case "RBF":
      return `=RBF(${points},${values},${xi},${each.smoothing ?? 0})`;
  }
}

/** The size the case's answers are measured against: the largest known value or expected answer, at least 1. */
export const caseScale = (each: RoundTwoCase): number =>
  Math.max(1, ...[...(each.knownY ?? []), ...(each.values ?? []), ...each.expected.filter((value) => value !== null)].map(Math.abs));
