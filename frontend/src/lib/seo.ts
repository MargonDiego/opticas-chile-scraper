/**
 * Search and link-preview metadata for the single catalog page.
 *
 * Kept as pure functions so the tags are unit-tested instead of living only in
 * Layout.astro markup. Every URL is absolute: crawlers and chat apps
 * (WhatsApp, Slack, X) ignore relative og:image values.
 */

export const SITE_NAME = "Ópticas Chile";

/** Static file in /public. Keep width/height in sync with the PNG itself. */
export const OG_IMAGE = {
  path: "/og-image.png",
  width: 1200,
  height: 630,
  type: "image/png",
  alt: "Ópticas Chile: los precios reales de los lentes en las ópticas de Chile",
} as const;

export interface SeoMetaEntry {
  name?: string;
  property?: string;
  content: string;
}

export interface SeoMetaInput {
  siteUrl: string;
  canonical: string;
  title: string;
  description: string;
}

function absolute(path: string, siteUrl: string): string {
  return new URL(path, siteUrl.endsWith("/") ? siteUrl : `${siteUrl}/`).href;
}

export function buildSeoMeta({ siteUrl, canonical, title, description }: SeoMetaInput): SeoMetaEntry[] {
  const image = absolute(OG_IMAGE.path, siteUrl);
  return [
    { property: "og:type", content: "website" },
    { property: "og:site_name", content: SITE_NAME },
    { property: "og:locale", content: "es_CL" },
    { property: "og:url", content: canonical },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:image", content: image },
    { property: "og:image:type", content: OG_IMAGE.type },
    { property: "og:image:width", content: String(OG_IMAGE.width) },
    { property: "og:image:height", content: String(OG_IMAGE.height) },
    { property: "og:image:alt", content: OG_IMAGE.alt },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: description },
    { name: "twitter:image", content: image },
    { name: "twitter:image:alt", content: OG_IMAGE.alt },
  ];
}

/**
 * schema.org WebSite with a SearchAction. The URL template uses the same `q`
 * parameter the catalog reads (see catalog-url.ts), so a search started from
 * a search engine lands on real results.
 */
export function buildWebsiteJsonLd(siteUrl: string) {
  const url = absolute("/", siteUrl);
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url,
    inLanguage: "es-CL",
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${url}?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

/** JSON for a <script type="application/ld+json"> body that can never close the tag. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
