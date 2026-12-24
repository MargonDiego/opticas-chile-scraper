import difflib
import re
import unicodedata
from typing import Optional

from src.models import ProductRead
from src.services.advisor_nlu import (
    BUDGET_CHEAP_KEYWORDS,
    BUDGET_EXPENSIVE_KEYWORDS,
    INTENT_SYNONYMS,
    OPTICAL_STOP_WORDS,
)

OPTICAL_BRAND_ALIASES = {
    "oakely": "oakley", "aokley": "oakley", "okley": "oakley", "oakly": "oakley",
    "rayban": "ray-ban", "ray ban": "ray-ban", "reiban": "ray-ban", "reban": "ray-ban",
    "arnet": "arnette", "arnett": "arnette",
    "voge": "vogue", "vog": "vogue",
    "karun": "karün", "carun": "karün",
    "polaroide": "polaroid",
    "polarizdo": "polarizado", "polarizada": "polarizado", "polarizados": "polarizados",
    "dorad": "dorado", "dorada": "dorado", "platead": "plateado", "plateada": "plateado",
    "armazon": "armazón", "armazones": "armazón", "marcos": "marco",
}


def normalize_text(value: Optional[str]) -> str:
    """Lowercase, strip accents and turn punctuation into spaces.

    "Armazón Niño (4-8 años)" -> "armazon nino 4 8 anos". Both the query terms
    and the product fields go through this, so "nino" matches "Niño" and
    "ray-ban" matches "Ray Ban".
    """
    if not value:
        return ""
    decomposed = unicodedata.normalize("NFKD", str(value).lower())
    without_accents = "".join(c for c in decomposed if not unicodedata.combining(c))
    return " ".join(re.sub(r"[^a-z0-9]+", " ", without_accents).split())


# Words that carry no product meaning. The advisor's list is reused as is (it
# already holds "lentes", "para", "de"...) plus the short function words it
# drops by length, and budget words, which are intents, not product names.
SEARCH_STOP_WORDS = {
    normalize_text(word)
    for word in (
        OPTICAL_STOP_WORDS
        | BUDGET_CHEAP_KEYWORDS
        | BUDGET_EXPENSIVE_KEYWORDS
        | {"a", "al", "y", "o", "u", "e", "mi", "mis", "me", "lo", "un", "es", "son", "muy", "su", "sus"}
    )
}

# Category words describe the catalog section, not a product. As synonyms they
# made every optical frame match "computador", so they are only kept when the
# user typed them.
_GENERIC_SYNONYMS = {"sol", "optico", "opticos", "armazon", "contacto"}

# Search-only entries. A key here REPLACES the advisor's INTENT_SYNONYMS entry:
# its screen synonyms "azul"/"blue" also match every blue frame, so the search
# uses phrases that only appear on blue-light filter products.
_EXTRA_SYNONYMS = {
    "nino": ["kids", "kid", "junior", "infantil", "nino", "nina"],
    "nina": ["kids", "kid", "junior", "infantil", "nino", "nina"],
    "infantil": ["kids", "kid", "junior", "infantil", "nino", "nina"],
    "guagua": ["kids", "kid", "baby", "infantil"],
    "leer": ["lectura", "lector", "presbicia"],
    "lectura": ["lectura", "lector", "presbicia"],
    "manejar": ["polar", "polarizad", "drive", "driving"],
    "conducir": ["polar", "polarizad", "drive", "driving"],
    "computador": ["luz azul", "filtro azul", "filtro", "blue light", "blue defense", "blue block"],
    "pantalla": ["luz azul", "filtro azul", "filtro", "blue light", "blue defense", "blue block"],
    "pantallas": ["luz azul", "filtro azul", "filtro", "blue light", "blue defense", "blue block"],
}


def _build_synonyms() -> dict[str, list[str]]:
    merged: dict[str, list[str]] = {}
    for source in (INTENT_SYNONYMS, _EXTRA_SYNONYMS):
        for key, values in source.items():
            bucket = merged[normalize_text(key)] = []
            for value in values:
                variant = normalize_text(value)
                if variant and variant not in _GENERIC_SYNONYMS and variant not in bucket:
                    bucket.append(variant)
    return merged


SEARCH_SYNONYMS = _build_synonyms()

# Spelling correction only for words long enough to be a typo of a brand:
# "sol" must not become the brand "Sole".
MIN_CORRECTABLE_LENGTH = 4


def _singular_forms(term: str) -> list[str]:
    """``term`` plus naive Spanish singulars: "dorados" -> "dorado", "infantiles" -> "infantil"."""
    forms = [term]
    if len(term) > 4 and term.endswith("es"):
        forms.append(term[:-2])
    if len(term) > 3 and term.endswith("s"):
        forms.append(term[:-1])
    return forms


def expand_and_correct_query(query: str, all_brands: list[str]) -> tuple[str, list[str]]:
    """Google-like query spelling correction and token expansion.

    Stopwords and short words are kept as typed: they are never brand typos,
    and correcting them changed the text sent to the embedding model.
    """
    raw_tokens = [t.strip().lower() for t in query.split() if t.strip()]
    expanded = set(raw_tokens)
    corrected_words = []

    for t in raw_tokens:
        corrected = t
        if t in OPTICAL_BRAND_ALIASES:
            corrected = OPTICAL_BRAND_ALIASES[t]
            expanded.add(corrected)
        elif (
            all_brands
            and len(t) >= MIN_CORRECTABLE_LENGTH
            and normalize_text(t) not in SEARCH_STOP_WORDS
        ):
            matches = difflib.get_close_matches(t.capitalize(), all_brands, n=1, cutoff=0.75)
            if matches:
                corrected = matches[0].lower()
                expanded.add(corrected)
        corrected_words.append(corrected)

    clean_corrected_query = " ".join(corrected_words)
    return clean_corrected_query, list(expanded)


def build_search_terms(query: str, all_brands: list[str]) -> list[list[str]]:
    """Group the query into terms, each with its accepted variants.

    One group per meaningful word: the corrected word, what was typed, their
    singular forms and synonyms. Stopwords produce no group. A product scores
    the best variant of each group once, so a name holding both "niño" and
    "kids" is not counted twice.
    """
    corrected_query, _ = expand_and_correct_query(query, all_brands)
    typed = [t for t in query.split() if t.strip()]
    corrected = corrected_query.split()

    groups: list[list[str]] = []
    for index, word in enumerate(corrected):
        candidates = [normalize_text(word)]
        if index < len(typed):
            candidates.append(normalize_text(typed[index]))
        if any(c in SEARCH_STOP_WORDS for c in candidates) or not any(candidates):
            continue

        variants: list[str] = []
        for candidate in candidates:
            for form in _singular_forms(candidate):
                for variant in [form, *SEARCH_SYNONYMS.get(form, [])]:
                    if variant and variant not in variants:
                        variants.append(variant)
        groups.append(variants)
    return groups


def _starts_a_word(variant: str, text: str) -> bool:
    """True when ``variant`` begins a word of ``text`` ("para" does not hit "Paracord")."""
    return bool(variant) and re.search(rf"(?<![a-z0-9]){re.escape(variant)}", text) is not None


def lexical_score(search_terms: list[list[str]], mapped: ProductRead) -> float:
    """Score a product's textual relevance against grouped search terms.

    ``search_terms`` comes from ``build_search_terms``. Each group adds the
    score of its best variant: brand 100, model name 60, category 30,
    description 15, or 80 for a near-miss spelling of the brand. Matches are
    accent-insensitive and anchored at word starts.
    """
    if not search_terms:
        return 0.0

    m_name = normalize_text(mapped.model_name)
    m_brand = normalize_text(mapped.brand)
    m_desc = normalize_text(mapped.description)
    m_cat = normalize_text(mapped.category)

    score = 0.0
    for group in search_terms:
        best = 0.0
        for variant in group:
            if _starts_a_word(variant, m_brand):
                best = max(best, 100.0)
            elif _starts_a_word(variant, m_name):
                best = max(best, 60.0)
            elif _starts_a_word(variant, m_cat):
                best = max(best, 30.0)
            elif _starts_a_word(variant, m_desc):
                best = max(best, 15.0)
            elif (
                len(variant) >= 4
                and m_brand
                and difflib.SequenceMatcher(None, variant, m_brand).ratio() >= 0.75
            ):
                best = max(best, 80.0)
        score += best

    return score


def cosine_distance_to_similarity(distance: Optional[float]) -> Optional[float]:
    """Map a pgvector cosine distance to a cosine similarity in [0.0, 1.0].

    pgvector's ``<=>`` operator returns the cosine distance (1 - cosine
    similarity), so similarity = 1 - distance. Floating point drift can push
    the value slightly outside the valid range, hence the clamp. Rounding to 4
    decimals keeps the API payload readable without hiding real differences.

    ``None`` (a row that did not come from the vector candidate set) maps to
    ``None`` as well: callers must not invent a score for lexical-only hits.
    """
    if distance is None:
        return None

    similarity = 1.0 - float(distance)
    if similarity != similarity:  # NaN guard: a broken vector is not a score.
        return None

    return round(min(1.0, max(0.0, similarity)), 4)


def apply_deal_filter(deal: str | None, mapped: ProductRead, price: float) -> bool:
    """Return True if the product should be kept under the given deal filter."""
    if deal == "disc-40":
        if not mapped.current_price_discount or not mapped.current_price_normal:
            return False
        pct = ((mapped.current_price_normal - mapped.current_price_discount) / mapped.current_price_normal) * 100.0
        return pct >= 40.0
    if deal == "disc-20":
        if not mapped.current_price_discount or not mapped.current_price_normal:
            return False
        pct = ((mapped.current_price_normal - mapped.current_price_discount) / mapped.current_price_normal) * 100.0
        return pct >= 20.0
    if deal == "under-50k":
        return 0 < price <= 50000
    if deal == "under-100k":
        return 0 < price <= 100000
    return True
