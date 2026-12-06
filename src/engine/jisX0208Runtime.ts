/** The JIS X 0208 table read from this runtime's EUC-JP decoder, once; empty where it has none. */

import { jisTableFrom, type JisTable, type PairDecoder } from "./jisX0208";

const EMPTY_TABLE: JisTable = { codeOfCharacter: new Map(), characterOfCode: new Map() };

function runtimeDecoder(): PairDecoder {
  const decoder = new TextDecoder("euc-jp", { fatal: true });
  return (bytes) => {
    try {
      return decoder.decode(bytes);
    } catch {
      return null;
    }
  };
}

function runtimeTable(): JisTable {
  try {
    return jisTableFrom(runtimeDecoder());
  } catch {
    return EMPTY_TABLE;
  }
}

const cache: { table?: JisTable } = {};

/** The table, read on first use. */
export const jisTable = (): JisTable => (cache.table ??= runtimeTable());
