# /// script
# requires-python = "==3.13.*"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1", "scikit-learn==1.10.0"]
# ///
"""Reference answers for NGRAMS and TFIDF.

NGRAMS is CountVectorizer(ngram_range=(n, n), stop_words=…, token_pattern=…).fit_transform, each term's column
summed and sorted by count descending, a tie by term (Python's string order). TFIDF is TfidfVectorizer with the
same settings (smooth idf, l2 norm): its feature names and each row's nonzero weights, and each document's top terms by weight
(a tie by term, terms of weight 0 left out). Corpora mix English sentences, stop words, one-letter words,
punctuation, digits, underscores, capitals, blank documents and Unicode that lowercases or tokenizes unusually;
the custom token patterns run over ASCII corpora, where Python's and JavaScript's regex classes agree.
A corpus with no term records "empty" (scikit-learn raises "empty vocabulary").

Writes tests/engine/fixtures/text-vectorize-reference.json, which tests/engine/test_text_vectorize.ts compares
the engine against. Regenerate with:
    uv run tests/tools/generate_text_vectorize_reference.py && yarn format
"""

import json
import random
import warnings
from pathlib import Path

from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS, CountVectorizer, TfidfVectorizer

FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
SEED = 74
CASES = 150
MOST_DOCUMENTS = 30
MOST_WORDS = 14
NS = [1, 1, 2, 3]
TOP_CHOICES = [None, 1, 3, 10]
BLANK_CHANCE = 0.1
UNICODE_CHANCE = 0.3
CUSTOM_PATTERN_CHANCE = 0.25
CUSTOM_STOP_WORDS = ["data", "the", "Report", "of", "x"]
CUSTOM_PATTERNS = [r"\S+", r"[a-z]+", r"([a-z]+)\d*", r"[a-z]\w*"]
WORDS = (
    "the a an of and to in data report Report sales sale customer customers ticket tickets service slow fast "
    "great bad refund order orders delivery late early price prices x y z i ok OK it's don't e-mail email "
    "2024 42 3.5 v2 user_id foo_bar __init__ hello hello HELLO world world quality support"
).split()
PUNCTUATION = ["", "", "", ",", ".", "!", "?", ";", " -", " (", ")"]
UNICODE_SAMPLES = [
    "Café",
    "café",
    "ΟΔΟΣ",
    "İstanbul",
    "Straße",
    "日本語のテキスト",
    "हिन्दी",
    "x² ½",
    "𝒜𝒷𝒸 𝐀𝐁",
    "naïve_test",
    "🙂🙂 ok",
    "ﬁne",
    "ǅemal",
    "Ⅻ chapter",
]

rng = random.Random(SEED)


def sentence(unicode):
    words = [rng.choice(WORDS) + rng.choice(PUNCTUATION) for _ in range(rng.randint(0, MOST_WORDS))]
    if unicode:
        words.insert(rng.randint(0, len(words)), rng.choice(UNICODE_SAMPLES))
    return " ".join(words)


def corpus(unicode):
    size = rng.randint(1, MOST_DOCUMENTS)
    return ["" if rng.random() < BLANK_CHANCE else sentence(unicode) for _ in range(size)]


def ranked_counts(vectorizer, texts):
    matrix = vectorizer.fit_transform(texts)
    totals = matrix.sum(axis=0).tolist()
    totals = totals[0] if isinstance(totals[0], list) else totals
    terms = [str(term) for term in vectorizer.get_feature_names_out()]
    return sorted(([term, int(total)] for term, total in zip(terms, totals)), key=lambda pair: (-pair[1], pair[0]))


def top_terms(row, terms, top):
    held = sorted(((weight, term) for weight, term in zip(row, terms) if weight > 0), key=lambda pair: (-pair[0], pair[1]))
    return [term for _weight, term in held[:top]] + [""] * max(top - len(held), 0)


def tfidf(settings, texts, top):
    vectorizer = TfidfVectorizer(**settings)
    rows = vectorizer.fit_transform(texts).toarray().tolist()
    # Each row as [column, weight] pairs for its terms: the dense rows are mostly zeros.
    held = [[[column, weight] for column, weight in enumerate(row) if weight != 0] for row in rows]
    terms = [str(term) for term in vectorizer.get_feature_names_out()]
    tops = None if top is None else [top_terms(row, terms, top) for row in rows]
    return {"vocabulary": terms, "weights": held, "topTerms": tops}


def case():
    custom_pattern = rng.random() < CUSTOM_PATTERN_CHANCE
    texts = corpus(unicode=not custom_pattern and rng.random() < UNICODE_CHANCE)
    n, top = rng.choice(NS), rng.choice(TOP_CHOICES)
    stop_words = rng.choice([None, "english", CUSTOM_STOP_WORDS])
    pattern = rng.choice(CUSTOM_PATTERNS) if custom_pattern else None
    return answered(texts, n, top, stop_words, pattern)


def answered(texts, n, top, stop_words, pattern):
    settings = {"ngram_range": (n, n), "stop_words": stop_words}
    if pattern is not None:
        settings["token_pattern"] = pattern
    recorded = {"texts": texts, "n": n, "top": top, "stopWords": stop_words, "pattern": pattern}
    try:
        counts = ranked_counts(CountVectorizer(**settings), texts)
    except ValueError as error:
        assert "empty vocabulary" in str(error)
        return {**recorded, "empty": True}
    return {**recorded, "empty": False, "counts": counts if top is None else counts[:top], **tfidf(settings, texts, top)}


# The custom stop list holds "Report", which never matches a lowercased token; scikit-learn warns, as it should.
warnings.simplefilter("ignore", UserWarning)
cases = [case() for _ in range(CASES)]
# One-letter words only, and a blank: no term at all.
cases.append(answered(["a b c", "", "I x"], 1, None, None, None))
# Only stop words: no term once they are left out.
cases.append(answered(["The and of", "it is"], 1, 3, "english", None))
# One heavy term first and many light ones after it: summing the squares in another order than the stored
# one (first appearance) rounds the row's length differently.
HEAVY_REPEATS, LIGHT_TERMS = 8192, 512
heavy = " ".join(["zz"] * HEAVY_REPEATS + [f"a{at:03d}" for at in range(LIGHT_TERMS)])
cases.append(answered([heavy, "zz", "zz"], 1, None, None, None))
# The same terms with the heavy one last in its document but first in the corpus: the order is corpus-wide.
light_first = " ".join([f"a{at:03d}" for at in range(LIGHT_TERMS)] + ["zz"] * HEAVY_REPEATS)
cases.append(answered(["zz", light_first, "zz"], 1, None, None, None))
payload = {"englishStopWords": sorted(ENGLISH_STOP_WORDS), "cases": cases}
(FIXTURES / "text-vectorize-reference.json").write_text(json.dumps(payload, ensure_ascii=False) + "\n")
print(f"wrote {len(cases)} cases, {sum(c['empty'] for c in cases)} with an empty vocabulary")
