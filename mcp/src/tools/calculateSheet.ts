import { calculateWorkbook, type CalculatedSheet } from "agentcalc";
import { addressOf, type GridPosition } from "../cellAddress.ts";
import { messagesOf, spilledPositions, valueAt, type CellMessage } from "../calculatedCells.ts";
import type { JsonCellValue } from "../cellValue.ts";
import { MAX_OUTPUT_CELLS } from "../limits.ts";
import type { CalculateSheetInput } from "../schemas.ts";
import { buildWorkbook, type BuiltSheet } from "../workbook.ts";

export interface SheetAnswer {
  name: string;
  cells: Record<string, JsonCellValue>;
  errors: CellMessage[];
}

export interface CalculateSheetAnswer {
  sheets: SheetAnswer[];
  /** Set when more than MAX_OUTPUT_CELLS cells would be answered; the rest are left out. */
  truncated: boolean;
}

/** The given cells, then every spilled cell not among them, each address once. */
const answeredAddresses = (built: BuiltSheet, calculated: CalculatedSheet): Map<string, GridPosition> => {
  const answered = new Map(built.placed.map(({ address, position }) => [address, position]));
  spilledPositions(calculated).forEach((position) => {
    const address = addressOf(position);
    if (!answered.has(address)) answered.set(address, position);
  });
  return answered;
};

const answerSheet = (built: BuiltSheet, calculated: CalculatedSheet, budget: number): { sheet: SheetAnswer; cut: boolean } => {
  const addresses = [...answeredAddresses(built, calculated)];
  const kept = addresses.slice(0, Math.max(0, budget));
  const cells = Object.fromEntries(kept.map(([address, position]) => [address, valueAt(calculated, position)]));
  return { sheet: { name: calculated.name, cells, errors: messagesOf(calculated) }, cut: kept.length < addresses.length };
};

export const calculateSheet = (input: CalculateSheetInput): CalculateSheetAnswer => {
  const built = buildWorkbook(input.sheets);
  const calculated = calculateWorkbook(
    built.map(({ data }) => data),
    { skipFormatting: true },
  );
  const answer: CalculateSheetAnswer = { sheets: [], truncated: false };
  built.forEach((sheet, index) => {
    const used = answer.sheets.reduce((total, { cells }) => total + Object.keys(cells).length, 0);
    const { sheet: answered, cut } = answerSheet(sheet, calculated[index], MAX_OUTPUT_CELLS - used);
    answer.sheets.push(answered);
    answer.truncated ||= cut;
  });
  return answer;
};
