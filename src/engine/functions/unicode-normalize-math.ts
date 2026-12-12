/**
 * The four Unicode normalization forms UNICODE.NORMALIZE gives, as Python's unicodedata.normalize names
 * them. The conversion is the runtime's String.prototype.normalize, so it follows the runtime's Unicode
 * version.
 */

export type NormalizationForm = "NFC" | "NFD" | "NFKC" | "NFKD";
const FORMS: readonly NormalizationForm[] = ["NFC", "NFD", "NFKC", "NFKD"];

const isForm = (name: string): name is NormalizationForm => FORMS.some((form) => form === name);

/** The form a name gives, read without regard to case or surrounding spaces; null for any other name. */
export function normalizationFormOf(name: string): NormalizationForm | null {
  const upper = name.trim().toUpperCase();
  return isForm(upper) ? upper : null;
}

/** `text` in `form`. */
export const normalizedText = (text: string, form: NormalizationForm): string => text.normalize(form);
