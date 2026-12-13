/** A request the tool cannot answer as given; its message tells the caller what to change. */
export class ToolInputError extends Error {
  override name = "ToolInputError";
}
