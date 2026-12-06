/**
 * JIS X 0208, the double-byte table ja-JP Excel's CODE and CHAR number characters by: row r, cell c
 * is the code (r + 32) × 256 + (c + 32), so `あ` (row 4, cell 2) is 9250. Only JIS X 0208's own rows
 * count (1–8 and 16–84), as Mac ja-JP has it; cp932's NEC row 13 and IBM rows are not codes. Pure:
 * the EUC-JP decoder the table is read from is passed in.
 */

export type PairDecoder = (bytes: Uint8Array) => string | null;

export interface JisTable {
  readonly codeOfCharacter: ReadonlyMap<string, number>;
  readonly characterOfCode: ReadonlyMap<number, string>;
}

// EUC-JP writes row r, cell c as the bytes 0xA0+r, 0xA0+c; the JIS code adds 0x20 to each.
const EUC_OFFSET = 0xa0;
const JIS_OFFSET = 0x20;
const BYTE_SIZE = 256;
const CELLS_PER_ROW = 94;
const ROW_RANGES: readonly (readonly [number, number])[] = [
  [1, 8],
  [16, 84],
];

// Windows' decoders give these cells a variant; the standard mapping (Apple's, and JIS's own) is the second.
const STANDARD_OF_VARIANT: ReadonlyMap<string, string> = new Map([
  ["～", "〜"],
  ["∥", "‖"],
  ["－", "−"],
  ["￠", "¢"],
  ["￡", "£"],
  ["￢", "¬"],
]);

const span = ([first, last]: readonly [number, number]): number[] => Array.from({ length: last - first + 1 }, (_, offset) => first + offset);
const cells = span([1, CELLS_PER_ROW]);
const jisCode = (row: number, cell: number): number => (row + JIS_OFFSET) * BYTE_SIZE + cell + JIS_OFFSET;

/** Each JIS X 0208 code and its standard character, where `decode` gives the cell one. */
function codedCharacters(decode: PairDecoder): [number, string][] {
  return ROW_RANGES.flatMap(span).flatMap((row) =>
    cells.flatMap((cell): [number, string][] => {
      const decoded = decode(new Uint8Array([EUC_OFFSET + row, EUC_OFFSET + cell]));
      return decoded === null ? [] : [[jisCode(row, cell), STANDARD_OF_VARIANT.get(decoded) ?? decoded]];
    }),
  );
}

/** The table both ways; a variant a Windows decoder gives reads as its standard character's code too. */
export function jisTableFrom(decode: PairDecoder): JisTable {
  const coded = codedCharacters(decode);
  const variants = [...STANDARD_OF_VARIANT].map(([variant, standard]): [string, string] => [standard, variant]);
  const codeOfCharacter = new Map(coded.map(([code, character]): [string, number] => [character, code]));
  variants.forEach(([standard, variant]) => {
    const code = codeOfCharacter.get(standard);
    if (code !== undefined) codeOfCharacter.set(variant, code);
  });
  return { codeOfCharacter, characterOfCode: new Map(coded) };
}
