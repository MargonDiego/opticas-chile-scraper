"""Lexical ranking of the semantic search: stopwords, synonyms, accents, word starts.

The product names below are real catalog names that ranked wrongly in
production (2026-12-24): "armazon para niño" returned an Oakley "Paracord" and
"GMO para descanso" because "para" was scored as a keyword and matched inside
other words.
"""

from datetime import datetime

from src.models import ProductRead
from src.services.search import (
    build_search_terms,
    expand_and_correct_query,
    lexical_score,
)

BRANDS = ["Ray-Ban", "Oakley", "Polaroid", "Sole", "Vogue", "Prada"]


def _product(model_name: str, brand: str = "Generic", category: str = "opticos", description: str = "") -> ProductRead:
    return ProductRead(
        id=model_name,
        store="gmo",
        store_product_id=model_name,
        brand=brand,
        model_name=model_name,
        category=category,
        description=description,
        url="https://example.com/p",
        created_at=datetime(2024, 1, 1),
        updated_at=datetime(2024, 1, 1),
    )


def _rank(query: str, products: list[ProductRead]) -> list[str]:
    terms = build_search_terms(query, BRANDS)
    scored = sorted(products, key=lambda p: -lexical_score(terms, p))
    return [p.model_name for p in scored]


def _all_variants(terms: list[list[str]]) -> set[str]:
    return {variant for group in terms for variant in group}


# --- stopwords ---------------------------------------------------------------

def test_stopwords_are_not_search_terms():
    variants = _all_variants(build_search_terms("lentes de sol para manejar con el auto", BRANDS))
    for stopword in ("de", "para", "con", "el"):
        assert stopword not in variants


def test_a_query_of_only_stopwords_has_no_terms():
    assert build_search_terms("para de la", BRANDS) == []


def test_stopword_does_not_match_inside_other_words():
    kids = _product("Polaroid Kids (4-8 años)", brand="Polaroid")
    paracord = _product("Anteojos Ópticos Oakley 0OX8209 Paracord X Satin Negro", brand="Oakley")
    descanso = _product("Cristales: GMO para descanso", brand="GMO")
    assert _rank("armazon para niño", [paracord, descanso, kids])[0] == kids.model_name
    terms = build_search_terms("armazon para niño", BRANDS)
    assert lexical_score(terms, paracord) == 0.0
    assert lexical_score(terms, descanso) == 0.0


# --- spelling correction -----------------------------------------------------

def test_short_words_are_not_corrected_into_brands():
    corrected, _ = expand_and_correct_query("lentes de sol para manejar", BRANDS)
    assert corrected.split() == ["lentes", "de", "sol", "para", "manejar"]


def test_stopwords_are_never_corrected():
    corrected, _ = expand_and_correct_query("para", ["Para", "Prada"])
    assert corrected == "para"


def test_brand_typos_are_still_corrected():
    corrected, _ = expand_and_correct_query("oakly polarizado", BRANDS)
    assert corrected.split()[0] == "oakley"
    corrected, _ = expand_and_correct_query("polaroyd", BRANDS)
    assert corrected == "polaroid"


# --- synonyms ----------------------------------------------------------------

def test_child_queries_reach_kids_products():
    kids = _product("Polaroid Kids (4-8 años)", brand="Polaroid")
    junior = _product("Vogue Junior VJ2001", brand="Vogue")
    adult = _product("Ray-Ban Aviator Classic", brand="Ray-Ban")
    for query in ("armazon para niño", "lentes para niña", "anteojos infantiles"):
        ranked = _rank(query, [adult, kids, junior])
        assert ranked[-1] == adult.model_name, query
        assert lexical_score(build_search_terms(query, BRANDS), kids) > 0, query


def test_reading_queries_reach_presbyopia_products():
    reading = _product("Lentes Ultra para presbicia", category="contacto")
    drops = _product("Ocuyal gotas para los ojos 10ml", category="accesorios")
    assert _rank("lentes para leer", [drops, reading])[0] == reading.model_name
    assert lexical_score(build_search_terms("lentes para leer", BRANDS), drops) < lexical_score(
        build_search_terms("lentes para leer", BRANDS), reading
    )


def test_screen_queries_reach_blue_light_products():
    blue = _product("Armazón Filtro Luz Azul Clear", description="bloquea la luz azul de pantallas")
    plain = _product("Lentes Ópticos Chaiten Negro")
    assert _rank("lentes para el computador", [plain, blue])[0] == blue.model_name


def test_screen_queries_do_not_match_the_colour_blue():
    terms = build_search_terms("lentes para el computador", BRANDS)
    for colour_only in ("Orca Azul", "SILICA CORD BLUE", "Lentes de Lectura Acrilens LH3083 Azul"):
        assert lexical_score(terms, _product(colour_only)) == 0.0, colour_only
    assert lexical_score(terms, _product("Gafas de filtro azul - Demi Black")) > 0


def test_driving_queries_reach_polarized_products():
    polar = _product("Lentes De Sol Unofficial 0UO5152 Matte Black Grey Polar", category="sol")
    plain = _product("Lentes De Sol Jack Pacific JK3008 Verde/Negro", category="sol")
    assert _rank("lentes de sol para manejar", [plain, polar])[0] == polar.model_name


def test_synonyms_of_one_word_count_once():
    """A product naming both 'niño' and 'kids' is not worth two separate matches."""
    both = _product("Kids Niño Azul")
    one = _product("Kids Azul")
    terms = build_search_terms("niño", BRANDS)
    assert lexical_score(terms, both) == lexical_score(terms, one)


# --- accents, plurals and word starts ------------------------------------------

def test_matching_ignores_accents():
    product = _product("Armazón Niño Azul")
    assert lexical_score(build_search_terms("armazon nino", BRANDS), product) == lexical_score(
        build_search_terms("armazón niño", BRANDS), product
    )
    assert lexical_score(build_search_terms("armazon nino", BRANDS), product) > 0


def test_plural_query_matches_singular_name():
    dorado = _product("Anteojos de Sol Seen 0NE5042 Dorado", category="sol")
    assert lexical_score(build_search_terms("dorados", BRANDS), dorado) > 0


def test_terms_match_word_starts_only():
    coronado = _product("Modelo Coronado Negro")
    assert lexical_score(build_search_terms("oro", BRANDS), coronado) == 0.0


def test_brand_match_still_outranks_name_match():
    by_brand = _product("Modelo 123", brand="Oakley")
    by_name = _product("Funda para Oakley", brand="Generic", category="accesorios")
    terms = build_search_terms("oakley", BRANDS)
    assert lexical_score(terms, by_brand) > lexical_score(terms, by_name) > 0
