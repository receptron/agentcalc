// Type guards for the values a parsed JSON fixture holds.

export const field = (value: object, name: string): unknown => Reflect.get(value, name);
export const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((cell) => typeof cell === "number");
export const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((cell) => typeof cell === "string");
export const isMatrix = (value: unknown): value is number[][] => Array.isArray(value) && value.every(isNumbers);
export const isStringGrid = (value: unknown): value is string[][] => Array.isArray(value) && value.every(isStrings);
