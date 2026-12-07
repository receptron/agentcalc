/**
 * The colour a number-format bracket names: an English name (`[Red]`), a palette entry (`[Color3]`,
 * ja-JP's `[色3]`), or a ja-JP name, which Excel reads from the bracket's first character, so `[水色]`
 * is cyan. ja-JP Excel refuses `[Red]` and en-US Excel refuses `[赤]`; the engine reads both. Pure.
 */

const ENGLISH_COLOURS = ["black", "blue", "cyan", "green", "magenta", "red", "white", "yellow"] as const;
type EnglishColour = (typeof ENGLISH_COLOURS)[number];

/** Each ja-JP colour character and the English colour it names. */
export const JAPANESE_COLOURS: Readonly<Record<string, EnglishColour>> = {
  黒: "black",
  青: "blue",
  水: "cyan",
  緑: "green",
  紫: "magenta",
  赤: "red",
  白: "white",
  黄: "yellow",
};

const PALETTE_COLOUR = /^(?:color|色)(\d+)$/i;
const PALETTE_SIZE = 56;

const isEnglishColour = (name: string): name is EnglishColour => ENGLISH_COLOURS.some((colour) => colour === name);

/** The palette entry `content` names, `color12` for `Color12` or `色12`; null outside the palette. */
function paletteColour(content: string): string | null {
  const index = Number(PALETTE_COLOUR.exec(content)?.[1]);
  return index >= 1 && index <= PALETTE_SIZE ? `color${index}` : null;
}

/** The colour a bracket holding `content` names, as its lower-case English name (`red`, `color12`);
 *  null when it names none. */
export function colourOf(content: string): string | null {
  const lower = content.toLowerCase();
  if (isEnglishColour(lower)) return lower;
  return JAPANESE_COLOURS[content.charAt(0)] ?? paletteColour(content);
}

/** Whether a bracket holding `content` names a colour. */
export const isColourName = (content: string): boolean => colourOf(content) !== null;
