# Release notes that fit GitHub's release body (#930)

The `v1.5.0` release job failed: `gh release create` refused the notes, as the `## 1.5.0` ChangeLog section is longer
than GitHub's release-body limit.

## Plan

- `scripts/releaseNotes.ts`: name the limit (`GITHUB_RELEASE_BODY_LIMIT`) and a budget kept below it
  (`RELEASE_NOTES_BUDGET`). Notes within the budget stay exactly as before (`fullReleaseNotes`). Past it, the notes
  are a pointer to the full section in `docs/ChangeLog.md` at the tag, the entries from the top that fit
  (`leadingEntries`), and the npm link.
- Where a cut is permitted, stated as what is allowed rather than what is refused: an entry starts at an unindented
  list item or ATX heading, and a cut may fall only after an entry in the leading run of entries none of whose lines
  holds a fence marker or opens an HTML block. The first other entry ends the run, so a cut never leaves a fence, an
  HTML block or a comment open around the npm link. This rejects some cuts that would be safe, by choice.
- `leadingEntries` binary-searches the cut points, building one prefix per probe.
- `taggedReleaseNotes` builds the ChangeLog link at the tag (`githubAnchor` for the anchor) and says whether the
  notes were shortened; `scripts/writeReleaseNotes.ts` prints the notes and says so on stderr, still exiting 0.
- The release workflow runs it with `yarn -s`, so Yarn's own banner and timing lines stay out of the notes.
- RELEASING.md: the budget, and what the local check reports.

## Verification

- Old and new modules side by side: the notes of every section on `main` within the budget are identical.
- Unit tests in `tests/build/test_releaseNotes.ts`: within / exactly at / past the budget, the empty section, cut
  points, nested / quoted / inline fences and HTML blocks, a dense section, the tagged link, and the CLI in a
  subprocess.
- `yarn -s tsx scripts/writeReleaseNotes.ts v1.5.0` exits 0 with notes within the budget.

No ChangeLog entry: release tooling is internal, as with the PR that added it.
