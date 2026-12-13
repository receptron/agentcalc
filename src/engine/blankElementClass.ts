// The blank element's class, apart from its readers (blankElement.ts) so the value types can name it.

/** The one blank element: an object of its own class, so no number, text, logical value or error is it. */
export class BlankElement {
  /** Tells the type apart from any other object a value could be mistaken for. */
  readonly kind = "blank element";

  /** @returns Empty text, as a blank cell shows. */
  toString(): string {
    return "";
  }
}
