// A formula's text with its defined names and structured references written out, before Excel's reading of it. Its own
// structured references go first, so a defined name spelled like a table or a column cannot reach into `Sales[Amount]`;
// those a name's definition brings in (a name defined as =Sales[Amount]) are written after the names. Pure.

/** `body` (a formula without its `=`) with `writeTables` applied before and after `writeNames`. */
export const withNamesAndTablesWritten = (body: string, writeNames: (text: string) => string, writeTables: (text: string) => string): string =>
  writeTables(writeNames(writeTables(body)));
