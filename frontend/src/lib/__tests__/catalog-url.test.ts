import { describe, expect, it } from "vitest";
import {
  CATALOG_URL_DEFAULTS,
  buildProductShareUrl,
  parseCatalogUrl,
  parseProductParam,
  serializeCatalogUrl,
  type CatalogUrlState,
} from "../catalog-url";

const withState = (patch: Partial<CatalogUrlState>): CatalogUrlState => ({
  ...CATALOG_URL_DEFAULTS,
  ...patch,
});

describe("parseCatalogUrl", () => {
  it("returns the defaults for an empty query", () => {
    expect(parseCatalogUrl("")).toEqual(CATALOG_URL_DEFAULTS);
    expect(parseCatalogUrl("?")).toEqual(CATALOG_URL_DEFAULTS);
  });

  it("reads every supported parameter", () => {
    const state = parseCatalogUrl(
      "?q=aviator&ia=1&tienda=gmo&categoria=sol&marca=Ray-Ban&oferta=disc-40&stock=1&orden=discount"
    );
    expect(state).toEqual({
      q: "aviator",
      semantic: true,
      store: "gmo",
      category: "sol",
      brand: "Ray-Ban",
      deal: "disc-40",
      inStock: true,
      sort: "discount",
    });
  });

  it("decodes spaces and accents", () => {
    expect(parseCatalogUrl("?q=lentes%20de%20sol&marca=Kar%C3%BCn")).toMatchObject({
      q: "lentes de sol",
      brand: "Karün",
    });
    expect(parseCatalogUrl("?q=lentes+de+sol").q).toBe("lentes de sol");
  });

  it.each([
    ["tienda", "falabella", "store"],
    ["categoria", "gafas", "category"],
    ["oferta", "disc-99", "deal"],
    ["orden", "random", "sort"],
  ] as const)("ignores an unknown %s=%s", (param, value, key) => {
    expect(parseCatalogUrl(`?${param}=${value}`)[key]).toBe(CATALOG_URL_DEFAULTS[key]);
  });

  it("only treats the literal 1 as true for flags", () => {
    expect(parseCatalogUrl("?stock=true&ia=yes")).toMatchObject({ inStock: false, semantic: false });
    expect(parseCatalogUrl("?stock=0&ia=0")).toMatchObject({ inStock: false, semantic: false });
  });

  it("trims text and drops blank values", () => {
    expect(parseCatalogUrl("?q=%20%20&marca=%20")).toMatchObject({ q: "", brand: null });
    expect(parseCatalogUrl("?q=%20oakley%20").q).toBe("oakley");
  });

  it("caps text at the API limits instead of sending an invalid request", () => {
    const state = parseCatalogUrl(`?q=${"a".repeat(400)}&marca=${"b".repeat(400)}`);
    expect(state.q).toHaveLength(150);
    expect(state.brand).toHaveLength(100);
  });

  it("uses the first value when a parameter repeats", () => {
    expect(parseCatalogUrl("?tienda=gmo&tienda=ryk").store).toBe("gmo");
  });

  it("does not throw on malformed percent-encoding", () => {
    expect(() => parseCatalogUrl("?q=%E0%A4%A")).not.toThrow();
  });
});

describe("serializeCatalogUrl", () => {
  it("writes nothing for the defaults", () => {
    expect(serializeCatalogUrl(CATALOG_URL_DEFAULTS)).toBe("");
  });

  it("omits every value equal to its default", () => {
    expect(serializeCatalogUrl(withState({ store: "ryk" }))).toBe("?tienda=ryk");
  });

  it("drops the semantic flag when there is no query", () => {
    expect(serializeCatalogUrl(withState({ semantic: true }))).toBe("");
  });

  it("round-trips every non-default state", () => {
    const state = withState({
      q: "lentes de sol",
      semantic: true,
      store: "place_vendome",
      category: "opticos",
      brand: "Karün",
      deal: "under-50k",
      inStock: true,
      sort: "price-desc",
    });
    expect(parseCatalogUrl(serializeCatalogUrl(state))).toEqual(state);
  });

  it("uses a stable parameter order", () => {
    const a = serializeCatalogUrl(withState({ sort: "recent", q: "x", store: "gmo" }));
    const b = serializeCatalogUrl(withState({ store: "gmo", q: "x", sort: "recent" }));
    expect(a).toBe(b);
    expect(a).toBe("?q=x&tienda=gmo&orden=recent");
  });

  it("keeps a product id when one is given", () => {
    expect(serializeCatalogUrl(withState({ store: "gmo" }), "gmo:p-1")).toBe(
      "?tienda=gmo&producto=gmo%3Ap-1"
    );
  });
});

describe("parseProductParam", () => {
  it.each(["gmo:prod-1", "karun:7486651924669", "place_vendome:abc_12.x"])(
    "accepts %s",
    (id) => {
      expect(parseProductParam(`?producto=${encodeURIComponent(id)}`)).toBe(id);
    }
  );

  it.each([
    "",
    "no-store-prefix",
    "GMO:upper",
    "gmo:",
    ":id",
    "gmo:has space",
    "gmo:../../etc",
    "gmo:a/b",
    `gmo:${"x".repeat(300)}`,
  ])("rejects %p", (id) => {
    expect(parseProductParam(`?producto=${encodeURIComponent(id)}`)).toBeNull();
  });

  it("returns null when the parameter is missing", () => {
    expect(parseProductParam("?tienda=gmo")).toBeNull();
  });
});

describe("buildProductShareUrl", () => {
  it("keeps only the product, dropping filters and hash", () => {
    expect(
      buildProductShareUrl("gmo:p-1", "https://lentes.example.cl/?tienda=ryk&q=x#buscar")
    ).toBe("https://lentes.example.cl/?producto=gmo%3Ap-1");
  });

  it("keeps a non-root path", () => {
    expect(buildProductShareUrl("gmo:p-1", "https://x.cl/catalogo/?q=a")).toBe(
      "https://x.cl/catalogo/?producto=gmo%3Ap-1"
    );
  });
});
