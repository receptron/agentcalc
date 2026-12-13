import { indexToColumn } from "agentcalc";
import { MAX_COLUMNS, MAX_ROWS } from "./limits.ts";
import { ToolInputError } from "./toolInputError.ts";

export interface GridPosition {
  row: number;
  col: number;
}

const A1_ADDRESS = /^([A-Z]{1,3})([1-9][0-9]{0,6})$/;
const ALPHABET_SIZE = 26;
const LETTER_A_CODE = "A".charCodeAt(0);

const columnIndex = (letters: string): number =>
  [...letters].reduce((index, letter) => index * ALPHABET_SIZE + (letter.charCodeAt(0) - LETTER_A_CODE + 1), 0) - 1;

/** A plain A1 address (no `$`, no sheet) as 0-based row and column, inside the grid the tools allow. */
export const parseAddress = (address: string): GridPosition => {
  const match = A1_ADDRESS.exec(address.toUpperCase());
  if (match === null) throw new ToolInputError(`"${address}" is not a plain A1 address such as B7 (no $, no sheet name)`);
  const [, letters = "", digits = ""] = match;
  const position = { row: Number(digits) - 1, col: columnIndex(letters) };
  if (position.row >= MAX_ROWS || position.col >= MAX_COLUMNS) {
    throw new ToolInputError(`${address} is outside the grid this server calculates: rows 1 to ${MAX_ROWS}, columns A to ${indexToColumn(MAX_COLUMNS - 1)}`);
  }
  return position;
};

export const addressOf = ({ row, col }: GridPosition): string => `${indexToColumn(col)}${row + 1}`;
