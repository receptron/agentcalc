# feat: NGRAMS and TFIDF (#74)

Text-column analysis for survey answers, reviews and tickets, following scikit-learn 1.10.0's
`CountVectorizer` and `TfidfVectorizer` with `ngram_range=(n, n)`.

## Signatures

- `NGRAMS(texts, [n], [top], [stop_words], [token_pattern])`
- `TFIDF(texts, [n], [top], [stop_words], [token_pattern])`

TFIDF takes stop_words and token_pattern too, so the two read a corpus the same way.

## Decisions

- **texts**: every cell, row by row, is one document. A blank cell is an empty document; a number or logical
  reads as its text; the first error cell is the answer.
- **Analysis** (scikit-learn's `build_analyzer`): `str.lower`, tokens by the pattern, stop words removed,
  then runs of n tokens joined by a space.
- **Default token pattern** `(?u)\b\w\w+\b` is written as `[\p{L}\p{N}_]{2,}`: Python's `\w` is
  `str.isalnum` or `_`, so a combining mark ends a run, and a run of Chinese or Japanese is one token.
- **token_pattern** uses REGEX's syntax (`compiledPattern`). With one capturing group the group is the
  token, as `re.findall` returns it; more than one group is `#VALUE!` (scikit-learn raises). REGEX matches as
  JavaScript does, for example: `\w`, `\d` and `\b` are ASCII, the next match starts one character on after an empty one, and a repeated group keeps the last
  repeat's capture. The fixtures use only patterns where Python and JavaScript agree; tests pin the named ones.
- **stop_words**: a lone TRUE (typed or computed, not read from a cell reference) is scikit-learn's English list (copied verbatim, checked against the fixture); FALSE
  or left out is none; a range or array is a custom list compared with the lowercased tokens as written.
- **Order**: the vocabulary is sorted by code point (Python's string order), not UTF-16 unit.
- **NGRAMS** spills term | count, the most frequent first, a tie by term; top keeps the first top rows.
- **TFIDF** spills a header row of the vocabulary over one row of weights per document; given top, each
  document's top heaviest terms instead, a tie by term, blank past the terms it holds.
- **Weights**: smooth idf, ln((1 + n) / (1 + df)) + 1, rows scaled to unit length; a document with no term
  has a row of 0s. The squares are summed in first-appearance order, scikit-learn's stored order. Compared within
  1e-15, as numpy's log may differ in the last bit.
- **Errors**: argument errors in order; `#NUM!` for n or top not a whole number from 1, or an answer
  larger than a sheet; `#CALC!` for an empty vocabulary (scikit-learn's "empty vocabulary").
- **README**: the issue asks for the CJK note there. The README carries no per-function detail and links to
  docs/functions.md, so the note sits in NGRAMS' and TFIDF's paragraph there.

## Tests

- tests/tools/generate_text_vectorize_reference.py (PEP 723, `uv run`): seeded corpora mixing English,
  stop words, one-letter words, punctuation, digits, underscores, blanks and Unicode (composed and
  decomposed é, Greek capitals, İ, ß, Japanese, Hindi, superscripts, fractions, astral letters, emoji,
  ligatures, titlecase digraphs, Roman numerals); stop lists; custom ASCII patterns; empty vocabularies.
- tests/engine/test_text_vectorize.ts: every fixture case through the rule, the smaller ones through a
  sheet; argument errors in documented order; the size cap; a seeded property test (`TEXT_SEED`) that
  counts add up to the terms and every TF-IDF row has unit length.
