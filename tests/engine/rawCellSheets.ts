// Sheets written as the raw values a workbook may hold, a formula as a cell and anything else bare, for
// the tests that a large or looping calculation answers at once.

export const AT_ONCE = { timeout: 10_000 };

export type Rows = (string | number | boolean | null)[][];

/** A sheet named `name` holding `rows`, each formula a cell and each other value bare. */
export const sheet = (name: string, rows: Rows) => ({
  name,
  data: rows.map((row) => row.map((v) => (typeof v === "string" && v.startsWith("=") ? { v } : v))),
});
