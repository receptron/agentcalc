// The pure half of the release notes: a version's ChangeLog section, and the notes built from it.

// A level-two ATX heading: up to three spaces of indent, as Markdown allows.
const SECTION_HEADING = /^ {0,3}## +(.*?)\s*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
// A closing fence carries nothing after its marker but spaces.
const CLOSING_FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;

/** Each line's heading text, or null for a line that is no heading or sits in a fenced code block. */
const headingsOutsideFences = (lines: string[]): (string | null)[] => {
  const state = { fence: "" };
  return lines.map((line) => {
    if (state.fence !== "") {
      const closing = CLOSING_FENCE.exec(line)?.[1];
      if (closing !== undefined && closing[0] === state.fence[0] && closing.length >= state.fence.length) state.fence = "";
      return null;
    }
    const marker = FENCE.exec(line)?.[1];
    if (marker !== undefined) {
      state.fence = marker;
      return null;
    }
    return SECTION_HEADING.exec(line)?.[1] ?? null;
  });
};

/** The body of `## <version>` in a ChangeLog, blank lines at either end dropped; null when there is no such section or it is empty. */
export const changelogSection = (changelog: string, version: string): string | null => {
  const lines = changelog.split(/\r?\n/);
  const headings = headingsOutsideFences(lines);
  const start = headings.indexOf(version);
  if (version === "" || start === -1) return null;
  const end = headings.findIndex((heading, index) => index > start && heading !== null);
  const body = lines
    .slice(start + 1, end === -1 ? lines.length : end)
    .join("\n")
    .trim();
  return body === "" ? null : body;
};

// An inline link's or image's target, and a reference definition's; the start of it, up to a space, `)` or `>`.
const INLINE_TARGET = /\]\(\s*<?([^\s)>]*)/g;
const REFERENCE_TARGET = /^ {0,3}\[[^\]]+\]:\s*<?([^\s>]*)/gm;
// An HTML attribute that names a URL, quoted or not.
const HTML_TARGET = /\b(?:href|src|action|poster|cite)\s*=\s*["']?([^"'\s>]*)/gi;
// A srcset lists several URLs; it is refused whole rather than parsed.
const SRCSET = /\b(srcset)\s*=/gi;
// A full or collapsed reference (`[text][label]`, `[text][]`) whose definition may lie outside the section; refused, use an inline link.
const REFERENCE_USE = /\](\[[^\]]*\])/g;
const ABSOLUTE_OR_ANCHOR = /^(?:[a-z][a-z0-9+.-]*:|#)/i;

/** The link targets a release page could not resolve: every one not written as an absolute URL or an anchor. Errs on the strict side. */
export const relativeLinkTargets = (section: string): string[] =>
  [
    ...section.matchAll(INLINE_TARGET),
    ...section.matchAll(REFERENCE_TARGET),
    ...section.matchAll(HTML_TARGET),
    ...section.matchAll(SRCSET),
    ...section.matchAll(REFERENCE_USE),
  ]
    .map((match) => match[1] ?? "")
    .filter((target) => !ABSOLUTE_OR_ANCHOR.test(target));

// GitHub refuses a release body longer than this, in characters.
export const GITHUB_RELEASE_BODY_LIMIT = 125_000;
// Kept free below the limit, as GitHub may count a character differently from a UTF-16 code unit.
const RELEASE_BODY_HEADROOM = 5_000;
export const RELEASE_NOTES_BUDGET = GITHUB_RELEASE_BODY_LIMIT - RELEASE_BODY_HEADROOM;

const npmLine = (packageName: string, version: string): string =>
  `📦 npm: [\`${packageName}@${version}\`](https://www.npmjs.com/package/${packageName}/v/${version})`;

/** The release notes in full: the version's ChangeLog section, then the npm link. */
export const fullReleaseNotes = (section: string, packageName: string, version: string): string => [section, "", npmLine(packageName, version), ""].join("\n");

/** The anchor GitHub gives a Markdown heading: lower case, punctuation dropped, each space a hyphen. */
export const githubAnchor = (heading: string): string =>
  heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "")
    .replace(/\s/g, "-");

// A cut may follow only an unindented bullet item or ATX heading whose other lines are blank or indented: nothing else is sure to end there.
const ENTRY_START = /^(?:[-*+]|#{1,6}) \S/;
// Markdown's blank is spaces and tabs only: a line of other whitespace, such as a no-break space, is text.
const CONTINUATION = /^(?:[ \t]*$| {2})/;
const THEMATIC_BREAK = /^([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
// A line that may leave something open past a cut: a fence marker, or what may be raw HTML (a tag or comment), anywhere in it.
const BLOCK_OPENER = /`{3}|~{3}|<[A-Za-z/!?]/;

/** Whether the lines from `start` to `end` form an entry a cut may follow. */
const isPlainEntry = (lines: string[], start: number, end: number): boolean =>
  ENTRY_START.test(lines[start] ?? "") &&
  !THEMATIC_BREAK.test(lines[start] ?? "") &&
  lines.slice(start + 1, end).every((line) => CONTINUATION.test(line)) &&
  lines.slice(start, end).every((line) => !BLOCK_OPENER.test(line));

/** The line index after each entry of the section's leading run of plain entries: the only places a cut is permitted. */
const cutPoints = (lines: string[]): number[] => {
  const starts = [0, ...lines.flatMap((line, index) => (index > 0 && ENTRY_START.test(line) ? [index] : []))];
  const ends = [...starts.slice(1), lines.length];
  const firstUnplain = starts.findIndex((start, entry) => !isPlainEntry(lines, start, ends[entry] ?? lines.length));
  return firstUnplain === -1 ? ends : ends.slice(0, firstUnplain);
};

/** The largest index below `count` that `accepted` holds for, or -1; `accepted` must hold for every index below one it holds for. */
const lastAccepted = (count: number, accepted: (index: number) => boolean): number => {
  const range = { low: -1, high: count };
  while (range.high - range.low > 1) {
    const middle = Math.floor((range.low + range.high) / 2);
    if (accepted(middle)) range.low = middle;
    else range.high = middle;
  }
  return range.low;
};

/** The longest run of whole entries from the top that `fits` accepts, or "" when not even the first does; `fits` must accept any shorter run. */
export const leadingEntries = (section: string, fits: (body: string) => boolean): string => {
  // Markdown ends a line at a bare CR too.
  const lines = section.split(/\r\n?|\n/);
  const ends = cutPoints(lines);
  // Built per probe rather than all at once: every prefix of a long section together runs to gigabytes.
  const bodyTo = (index: number): string =>
    lines
      .slice(0, ends[index])
      .join("\n")
      .replace(/[ \t\n]+$/, "");
  const last = lastAccepted(ends.length, (index) => fits(bodyTo(index)));
  return last === -1 ? "" : bodyTo(last);
};

/** Notes that fit the budget: a link to the full section, the entries from the top that fit, and the npm link. */
const shortenedReleaseNotes = (section: string, packageName: string, version: string, changelogUrl: string, budget: number): string => {
  const pointer = `The full notes for ${version} are in the [ChangeLog](${changelogUrl}).`;
  const notesWith = (body: string): string => [pointer, body, npmLine(packageName, version)].filter((part) => part !== "").join("\n\n") + "\n";
  return notesWith(leadingEntries(section, (body) => notesWith(body).length <= budget));
};

/** The release notes: in full when they fit the budget, else shortened to entries from the top and a link to the ChangeLog. */
export const releaseNotes = (section: string, packageName: string, version: string, changelogUrl: string, budget = RELEASE_NOTES_BUDGET): string => {
  const full = fullReleaseNotes(section, packageName, version);
  return full.length <= budget ? full : shortenedReleaseNotes(section, packageName, version, changelogUrl, budget);
};

const REPOSITORY_URL = "https://github.com/receptron/agentcalc";

/** The notes for a tag, linking the ChangeLog at that tag, and whether they had to be shortened. */
export const taggedReleaseNotes = (section: string, packageName: string, version: string, tag: string): { notes: string; shortened: boolean } => {
  const changelogUrl = `${REPOSITORY_URL}/blob/${tag}/docs/ChangeLog.md#${githubAnchor(version)}`;
  const notes = releaseNotes(section, packageName, version, changelogUrl);
  return { notes, shortened: notes !== fullReleaseNotes(section, packageName, version) };
};
