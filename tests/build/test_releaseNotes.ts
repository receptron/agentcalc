// The release notes come from the ChangeLog: exactly the version's section, its links pinned to the tag.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { changelogSection, linksAtTag, releaseNotes } from "../../scripts/releaseNotes.ts";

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
  it("keeps sub-headings inside the section, and reads CRLF", () => {
    assert.equal(changelogSection("## 1.0.0\n### Fixed\n- a\n## 0.9.0\n- b", "1.0.0"), "### Fixed\n- a");
    assert.equal(changelogSection("## 1.0.0\r\n- a\r\n## 0.9.0\r\n- b", "1.0.0"), "- a");
  });
});

describe("linksAtTag", () => {
  const URL = "https://github.com/o/r";
  it("points a relative link at the docs folder as of the tag", () => {
    assert.equal(linksAtTag("see [api](engine.api.md).", URL, "v1.0.0"), "see [api](https://github.com/o/r/blob/v1.0.0/docs/engine.api.md).");
  });
  it("keeps a link's title out of its target", () => {
    assert.equal(linksAtTag('[api](engine.api.md "API")', URL, "v1.0.0"), '[api](https://github.com/o/r/blob/v1.0.0/docs/engine.api.md "API")');
  });
  it("leaves absolute links, anchors and root paths alone", () => {
    for (const text of ["[a](https://x.y/z)", "[b](#top)", "[c](/abs)", "[d](mailto:a@b.c)", "no links"]) assert.equal(linksAtTag(text, URL, "v1.0.0"), text);
  });
});

describe("releaseNotes", () => {
  it("appends the npm link for the version", () => {
    assert.equal(releaseNotes("- New.", "agentcalc", "1.1.0"), "- New.\n\n📦 npm: [`agentcalc@1.1.0`](https://www.npmjs.com/package/agentcalc/v/1.1.0)\n");
  });
});
