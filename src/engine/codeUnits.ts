/** The UTF-16 units of `text`, so a position in the array is the same position in the string: `Array.from`
 *  steps by code point, and an astral character would shift every later position by one. */
export const codeUnits = (text: string): string[] => text.split("");
