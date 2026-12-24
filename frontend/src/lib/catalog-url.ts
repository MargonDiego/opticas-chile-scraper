/**
 * Catalog state <-> URL query string.
 *
 * Parameter names are Spanish because they are visible to users who share
 * the link. Defaults are never written, so a clean catalog has a clean URL.
 * Every value read from the URL is validated: anything unknown falls back to
 * its default instead of reaching the API.
 *
 * Keep the id lists below in sync with STORES, CATEGORIES, DEAL_FILTERS and
 * SORT_OPTIONS in CatalogExplorer.tsx.
 */

export const STORE_IDS = [
  "all",
  "gmo",
  "place_vendome",
  "ryk",
  "schilling",
  "econopticas",
  "karun",
  "lentesplus",
] as const;
export const CATEGORY_IDS = ["all", "sol", "opticos", "contacto"] as const;
export const DEAL_IDS = ["all", "disc-40", "disc-20", "under-50k", "under-100k"] as const;
export const SORT_IDS = ["price-asc", "price-desc", "discount", "recent"] as const;

export type CatalogSort = (typeof SORT_IDS)[number];

export interface CatalogUrlState {
  q: string;
  semantic: boolean;
  store: string;
  category: string;
  brand: string | null;
  deal: string;
  inStock: boolean;
  sort: CatalogSort;
}

export const CATALOG_URL_DEFAULTS: CatalogUrlState = {
  q: "",
  semantic: false,
  store: "all",
  category: "all",
  brand: null,
  deal: "all",
  inStock: false,
  sort: "price-asc",
};

/** Same limits the API enforces on `search` and `brand`. */
const MAX_QUERY_LENGTH = 150;
const MAX_BRAND_LENGTH = 100;

/** "<store>:<id>" with no spaces, slashes or other URL-significant characters. */
const PRODUCT_ID_PATTERN = /^[a-z0-9_]+:[A-Za-z0-9._-]{1,200}$/;

const PARAM = {
  q: "q",
  semantic: "ia",
  store: "tienda",
  category: "categoria",
  brand: "marca",
  deal: "oferta",
  inStock: "stock",
  sort: "orden",
  product: "producto",
} as const;

function oneOf<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function text(value: string | null, max: number): string {
  return (value ?? "").trim().slice(0, max);
}

export function parseCatalogUrl(search: string): CatalogUrlState {
  const params = new URLSearchParams(search);
  const brand = text(params.get(PARAM.brand), MAX_BRAND_LENGTH);
  return {
    q: text(params.get(PARAM.q), MAX_QUERY_LENGTH),
    semantic: params.get(PARAM.semantic) === "1",
    store: oneOf(params.get(PARAM.store), STORE_IDS, "all"),
    category: oneOf(params.get(PARAM.category), CATEGORY_IDS, "all"),
    brand: brand || null,
    deal: oneOf(params.get(PARAM.deal), DEAL_IDS, "all"),
    inStock: params.get(PARAM.inStock) === "1",
    sort: oneOf(params.get(PARAM.sort), SORT_IDS, "price-asc"),
  };
}

export function parseProductParam(search: string): string | null {
  const value = new URLSearchParams(search).get(PARAM.product);
  return value && PRODUCT_ID_PATTERN.test(value) ? value : null;
}

/** Query string (with leading "?") or "" when everything is at its default. */
export function serializeCatalogUrl(state: CatalogUrlState, productId?: string | null): string {
  const params = new URLSearchParams();
  const q = state.q.trim();
  if (q) params.set(PARAM.q, q);
  if (q && state.semantic) params.set(PARAM.semantic, "1");
  if (state.store !== CATALOG_URL_DEFAULTS.store) params.set(PARAM.store, state.store);
  if (state.category !== CATALOG_URL_DEFAULTS.category) params.set(PARAM.category, state.category);
  if (state.brand) params.set(PARAM.brand, state.brand);
  if (state.deal !== CATALOG_URL_DEFAULTS.deal) params.set(PARAM.deal, state.deal);
  if (state.inStock) params.set(PARAM.inStock, "1");
  if (state.sort !== CATALOG_URL_DEFAULTS.sort) params.set(PARAM.sort, state.sort);
  if (productId) params.set(PARAM.product, productId);
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** Link to a single product: current page, no filters, no hash. */
export function buildProductShareUrl(productId: string, currentHref: string): string {
  const url = new URL(currentHref);
  url.search = new URLSearchParams({ [PARAM.product]: productId }).toString();
  url.hash = "";
  return url.toString();
}
