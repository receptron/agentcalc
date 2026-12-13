// The release notes come from the ChangeLog: exactly the version's section, refused when a link would not resolve on the release page.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { changelogSection, relativeLinkTargets, releaseNotes } from "../../scripts/releaseNotes.ts";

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

describe("releaseNotes", () => {
  it("appends the npm link for the version", () => {
    assert.equal(releaseNotes("- New.", "agentcalc", "1.1.0"), "- New.\n\n📦 npm: [`agentcalc@1.1.0`](https://www.npmjs.com/package/agentcalc/v/1.1.0)\n");
  });
});
