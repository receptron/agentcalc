// The release notes come from the ChangeLog: exactly the version's section, refused when a link would not resolve on the release page.

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  changelogSection,
  fullReleaseNotes,
  GITHUB_RELEASE_BODY_LIMIT,
  githubAnchor,
  leadingEntries,
  RELEASE_NOTES_BUDGET,
  relativeLinkTargets,
  releaseNotes,
  taggedReleaseNotes,
} from "../../scripts/releaseNotes.ts";

const CHANGELOG = ["# ChangeLog", "", "## 1.1.0", "", "- New.", "", "## 1.0.10", "", "- Ten.", "", "## 1.0.1", "- One.", "", "## 1.0.0", "", "First."].join(
  "\n",
);

describe("changelogSection", () => {
  it("answers the section between its heading and the next, trimmed", () => {
    assert.equal(changelogSection(CHANGELOG, "1.1.0"), "- New.");
    assert.equal(changelogSection(CHANGELOG, "1.0.1"), "- One.");
    assert.equal(changelogSection(CHANGELOG, "1.0.0"), "First.");
  });
  it("matches the whole version, not a prefix of a longer one", () => {
    assert.equal(changelogSection(CHANGELOG, "1.0.10"), "- Ten.");
    assert.equal(changelogSection(CHANGELOG, "1.0"), null);
    assert.equal(changelogSection(CHANGELOG, "1.1"), null);
  });
  it("is null for a missing or empty section, and for empty input", () => {
    assert.equal(changelogSection(CHANGELOG, "2.0.0"), null);
    assert.equal(changelogSection("## 2.0.0\n\n## 1.0.0\nx", "2.0.0"), null);
    assert.equal(changelogSection("", "1.0.0"), null);
    assert.equal(changelogSection(CHANGELOG, ""), null);
  });
  it("reads a heading indented up to three spaces, at either end of the section", () => {
    assert.equal(changelogSection("   ## 1.0.1\n- a\n  ## 1.0.0\n- b", "1.0.1"), "- a");
    assert.equal(changelogSection("## 1.0.1\n- a\n    ## not a heading\n## 1.0.0", "1.0.1"), "- a\n    ## not a heading");
  });
  it("ignores headings inside fenced code blocks, of either fence character", () => {
    const fenced = [
      "# ChangeLog",
      "```md",
      "## 1.1.0",
      "- example",
      "```",
      "## 1.1.0",
      "- real",
      "~~~",
      "## 1.0.0",
      "```",
      "~~~",
      "- still real",
      "## 1.0.0",
      "- old",
    ].join("\n");
    assert.equal(changelogSection(fenced, "1.1.0"), ["- real", "~~~", "## 1.0.0", "```", "~~~", "- still real"].join("\n"));
    assert.equal(changelogSection(fenced, "1.0.0"), "- old");
    assert.equal(changelogSection("````\n```\n## 1.0.0\n````\n## 1.0.0\nx", "1.0.0"), "x");
    assert.equal(changelogSection("```\n## 1.0.0\nnever closed", "1.0.0"), null);
    assert.equal(changelogSection("```md\n```not a close\n## 1.1.0\n- example\n```  \n## 1.1.0\n- real", "1.1.0"), "- real");
  });
  it("keeps sub-headings inside the section, and reads CRLF", () => {
    assert.equal(changelogSection("## 1.0.0\n### Fixed\n- a\n## 0.9.0\n- b", "1.0.0"), "### Fixed\n- a");
    assert.equal(changelogSection("## 1.0.0\r\n- a\r\n## 0.9.0\r\n- b", "1.0.0"), "- a");
  });
});

describe("relativeLinkTargets", () => {
  it("lists inline, image, angle-bracket and reference targets that are not absolute", () => {
    assert.deepEqual(relativeLinkTargets("see [api](engine.api.md)"), ["engine.api.md"]);
    assert.deepEqual(relativeLinkTargets("![chart](img/a.png) and [x](<my file.md>)"), ["img/a.png", "my"]);
    // A target with a parenthesis is reported up to it: enough to find the link, and the release still fails.
    assert.deepEqual(relativeLinkTargets('[a](engine(v2).md "T") and [b](/abs)'), ["engine(v2", "/abs"]);
    assert.deepEqual(relativeLinkTargets("[ref]: docs/engine.md\n  [ok]: https://x.y"), ["docs/engine.md"]);
    assert.deepEqual(relativeLinkTargets("[empty]()"), [""]);
    assert.deepEqual(relativeLinkTargets("<a href=\"docs/engine.md\">API</a> <img src=chart.png> <a HREF = 'x.md'>"), ["docs/engine.md", "chart.png", "x.md"]);
    assert.deepEqual(relativeLinkTargets('<img srcset="https://cdn.example/a.png 1x, /a@2x.png 2x">'), ["srcset"]);
    assert.deepEqual(relativeLinkTargets("See [API][api] and [docs][]."), ["[api]", "[]"]);
  });
  it("accepts absolute URLs of any scheme, anchors, and text without links", () => {
    for (const text of [
      "[a](https://x.y/z)",
      "[b](#top)",
      "[c](mailto:a@b.c)",
      "[d]( HTTPS://X.Y )",
      "[ref]: https://x.y",
      '<a href="https://x.y">a</a>',
      "<img src='#top'>",
      "no links",
      "",
      "a [bracket] (paren)",
    ]) {
      assert.deepEqual(relativeLinkTargets(text), [], text);
    }
  });
});

const URL = "https://github.com/o/r/blob/v1.1.0/docs/ChangeLog.md#110";
const NPM = "📦 npm: [`agentcalc@1.1.0`](https://www.npmjs.com/package/agentcalc/v/1.1.0)";
const POINTER = `The full notes for 1.1.0 are in the [ChangeLog](${URL}).`;
// Longer than the pointer to the ChangeLog, so that dropping this entry is what brings the notes within a budget.
const LONG_ENTRY_LENGTH = 1000;
const ENTRIES = [
  "- First entry.",
  "  continued.",
  "- Second.",
  "  indented.",
  `- Third ${"x".repeat(LONG_ENTRY_LENGTH)}.`,
  "  ```",
  "  code",
  "  ```",
  "- Fourth.",
];
const FIRST = ENTRIES.slice(0, 2).join("\n");
const FIRST_TWO = ENTRIES.slice(0, 4).join("\n");
// The limit GitHub's refusal states ("maximum is 125000 characters"), kept apart from the constant under test.
const GITHUB_STATED_LIMIT = 125_000;
const SECTION = ENTRIES.join("\n");
// Enough that every prefix held at once would run to gigabytes; four characters per entry.
const DENSE_ENTRIES = 40_000;
const shortened = (body: string): string => [POINTER, body, NPM].filter((part) => part !== "").join("\n\n") + "\n";

describe("releaseNotes", () => {
  it("appends the npm link for the version", () => {
    assert.equal(releaseNotes("- New.", "agentcalc", "1.1.0", URL), `- New.\n\n${NPM}\n`);
  });
  it("leaves notes within the budget whole, up to exactly the budget", () => {
    const full = fullReleaseNotes(SECTION, "agentcalc", "1.1.0");
    assert.equal(releaseNotes(SECTION, "agentcalc", "1.1.0", URL, full.length), full);
    assert.equal(releaseNotes(SECTION, "agentcalc", "1.1.0", URL), full);
    assert.equal(releaseNotes("", "agentcalc", "1.1.0", URL), `\n\n${NPM}\n`);
  });
  it("past the budget, keeps whole entries from the top, the ChangeLog link and the npm link", () => {
    const full = fullReleaseNotes(SECTION, "agentcalc", "1.1.0");
    assert.equal(releaseNotes(SECTION, "agentcalc", "1.1.0", URL, full.length - 1), shortened(FIRST_TWO));
    assert.equal(releaseNotes(SECTION, "agentcalc", "1.1.0", URL, shortened(FIRST_TWO).length), shortened(FIRST_TWO));
    assert.equal(releaseNotes(SECTION, "agentcalc", "1.1.0", URL, shortened(FIRST_TWO).length - 1), shortened(FIRST));
    assert.equal(releaseNotes(SECTION, "agentcalc", "1.1.0", URL, 0), shortened(""));
  });
  it("at every budget, is the full notes exactly when they fit, and otherwise fits whenever the pointer and npm link alone do", () => {
    const full = fullReleaseNotes(SECTION, "agentcalc", "1.1.0");
    Array.from({ length: full.length + 1 }, (_, budget) => budget).forEach((budget) => {
      const notes = releaseNotes(SECTION, "agentcalc", "1.1.0", URL, budget);
      assert.equal(notes === full, full.length <= budget, `budget ${budget}`);
      if (notes !== full) assert.ok(notes.length <= budget || notes === shortened(""), `budget ${budget}`);
    });
  });
  it("budgets below GitHub's limit, so a section of any length makes a body GitHub accepts", () => {
    assert.ok(RELEASE_NOTES_BUDGET < GITHUB_RELEASE_BODY_LIMIT && GITHUB_RELEASE_BODY_LIMIT <= GITHUB_STATED_LIMIT);
    const long = Array.from({ length: GITHUB_RELEASE_BODY_LIMIT / 10 }, (_, index) => `- Entry ${index}.`).join("\n");
    const notes = releaseNotes(long, "agentcalc", "1.1.0", URL);
    assert.ok(notes.length <= RELEASE_NOTES_BUDGET);
    assert.ok(notes.startsWith(`${POINTER}\n\n- Entry 0.\n`) && notes.endsWith(`\n\n${NPM}\n`));
  });
});

describe("leadingEntries", () => {
  it("cuts only between top-level entries, and never past the first that may open a block", () => {
    const cuts = new Set(Array.from({ length: SECTION.length + 1 }, (_, length) => leadingEntries(SECTION, (body) => body.length <= length)));
    assert.deepEqual([...cuts], ["", FIRST, FIRST_TWO]);
    assert.equal(
      leadingEntries(SECTION, () => true),
      FIRST_TWO,
    );
  });
  it('answers "" for an empty section or when nothing fits', () => {
    assert.equal(
      leadingEntries("", () => true),
      "",
    );
    assert.equal(
      leadingEntries(SECTION, () => false),
      "",
    );
  });
});

describe("leadingEntries: where a cut is permitted", () => {
  it("cuts after bullet items and ATX headings whose other lines are blank or indented", () => {
    const section = "- a\n\n  more\n* b\n+ c\n## H\n- d";
    const cuts = new Set(Array.from({ length: section.length + 1 }, (_, length) => leadingEntries(section, (body) => body.length <= length)));
    assert.deepEqual([...cuts], ["", "- a\n\n  more", "- a\n\n  more\n* b", "- a\n\n  more\n* b\n+ c", "- a\n\n  more\n* b\n+ c\n## H", section]);
  });
  it("never cuts after a paragraph, an ordered item, a lazy, Setext or quoted line, or past one", () => {
    for (const section of [
      "Intro\n2. next",
      "Summary\n-\n  more",
      "1. one\n- two",
      "- one\ncontinued\n- two",
      "- one\n> quoted\n- two",
      "- one\n===\n- two",
      "-\tone\n- two",
      "- - -\n- next",
      "* * *\n- next",
      "- one\n\u00a0\n- next",
    ]) {
      assert.equal(
        leadingEntries(section, () => true),
        "",
        section,
      );
    }
  });
  it("keeps a trailing no-break space, which Markdown does not count as blank", () => {
    assert.equal(
      leadingEntries("- one\n  two\u00a0\n- next ``` x", () => true),
      "- one\n  two\u00a0",
    );
  });
  it("reads a bare CR as a line end, so an HTML comment after one still stops the run", () => {
    assert.equal(
      leadingEntries("- one\r<!--\n- hidden\n-->", () => true),
      "",
    );
    assert.equal(
      leadingEntries("- one\r- two\r\n<!--\n-->", () => true),
      "- one",
    );
  });
  it("finds the cut in a section of very many short entries", () => {
    const lines = Array.from({ length: DENSE_ENTRIES }, () => "- a");
    assert.equal(
      leadingEntries(lines.join("\n"), (body) => body.length <= DENSE_ENTRIES),
      lines.slice(0, DENSE_ENTRIES / 4).join("\n"),
    );
  });
});

describe("leadingEntries: fences and raw HTML", () => {
  it("never cuts after an entry with a fence marker or an HTML block, nested, quoted or inline", () => {
    for (const section of [
      "- first\n\n    ~~~\n    code\n  ~~~\n\n~~~\n- inside\n~~~\n- last",
      "> ~~~\n> - code\n> ~~~\n- next",
      "- a ``` b\n\n```\n- inside\n```\n- last",
      "```\n- inside\n```\n- last",
      "<details>\n\n- inside\n\n</details>\n- last",
      "- <!--\n- <div> -->\n  text",
      "- <table>\n- next",
      "- item\n  > <!--\n- next",
      "- a <b>bold\n- next",
      "- see <https://example.com>\n- next",
    ]) {
      assert.equal(
        leadingEntries(section, () => true),
        "",
        section,
      );
    }
    assert.equal(
      leadingEntries("- a\n- first\n\n<!--\n- hidden\n-->\n- next", () => true),
      "- a",
    );
  });
});

describe("githubAnchor", () => {
  it("drops punctuation, lowers case and turns spaces into hyphens, as GitHub's heading ids do", () => {
    assert.equal(githubAnchor("1.5.0"), "150");
    assert.equal(githubAnchor("2.0.0-beta.1"), "200-beta1");
    assert.equal(githubAnchor(" Unreleased Changes "), "unreleased-changes");
    assert.equal(githubAnchor(""), "");
  });
});

describe("taggedReleaseNotes", () => {
  it("links the ChangeLog section at the tag, and says whether the notes were shortened", () => {
    assert.deepEqual(taggedReleaseNotes("- New.", "agentcalc", "1.1.0", "v1.1.0"), { notes: `- New.\n\n${NPM}\n`, shortened: false });
    const long = `- ${"x".repeat(RELEASE_NOTES_BUDGET)}`;
    const tagged = taggedReleaseNotes(long, "agentcalc", "1.1.0", "v1.1.0");
    assert.equal(tagged.shortened, true);
    assert.equal(
      tagged.notes,
      `The full notes for 1.1.0 are in the [ChangeLog](https://github.com/receptron/agentcalc/blob/v1.1.0/docs/ChangeLog.md#110).\n\n${NPM}\n`,
    );
  });
});

describe("writeReleaseNotes", () => {
  const root = path.resolve(import.meta.dirname, "..", "..");
  const run = (tag: string) =>
    spawnSync(process.execPath, ["--import", "tsx", path.join(root, "scripts", "writeReleaseNotes.ts"), tag], { cwd: root, encoding: "utf8" });
  const isManifest = (value: unknown): value is { name: string; version: string } =>
    typeof value === "object" && value !== null && "name" in value && "version" in value && typeof value.name === "string" && typeof value.version === "string";
  it("prints exactly the tagged notes on stdout, exits 0, and says on stderr only when it shortened them", () => {
    const manifest: unknown = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
    assert.ok(isManifest(manifest));
    const section = changelogSection(readFileSync(path.join(root, "docs", "ChangeLog.md"), "utf8"), manifest.version);
    assert.ok(section !== null);
    const expected = taggedReleaseNotes(section, manifest.name, manifest.version, `v${manifest.version}`);
    const result = run(`v${manifest.version}`);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, expected.notes);
    assert.equal(result.stderr.includes("notes exceed"), expected.shortened);
  });
  it("fails on a tag that is not the package's version", () => {
    const result = run("v0.0.0-not-this");
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
  });
});
