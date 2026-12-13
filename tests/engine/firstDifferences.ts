/** The first `limit` cells, row by row, where `expected` and `actual` differ, each described for the console. */
export function firstDifferences(expected: readonly (readonly unknown[])[], actual: readonly (readonly string[])[], limit: number): string[] {
  const maxRows = Math.max(expected.length, actual.length);
  const differences: string[] = [];

  for (let i = 0; i < maxRows && differences.length < limit; i++) {
    const expectedRow = expected[i] || [];
    const actualRow = actual[i] || [];
    const maxCols = Math.max(expectedRow.length, actualRow.length);

    for (let j = 0; j < maxCols && differences.length < limit; j++) {
      const expectedCell = expectedRow[j] !== undefined ? String(expectedRow[j]) : undefined;
      const actualCell = actualRow[j] !== undefined ? String(actualRow[j]) : undefined;

      if (expectedCell !== actualCell) {
        differences.push(`  Row ${i + 1}, Col ${j + 1}:\n    Expected: "${expectedCell}"\n    Actual:   "${actualCell}"`);
      }
    }
  }

  return differences;
}
