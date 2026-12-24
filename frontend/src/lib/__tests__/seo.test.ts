import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseCatalogUrl } from "../catalog-url";
import {
  OG_IMAGE,
  SITE_NAME,
  buildSeoMeta,
  buildWebsiteJsonLd,
  serializeJsonLd,
} from "../seo";

const SITE = "https://lentes.ste-tellega.com/";
// __dirname, not import.meta.url: under jsdom the latter is not a file URL.
const publicFile = (name: string) => resolve(__dirname, "../../../public", name);

/** Width and height from a PNG's IHDR chunk (bytes 16-23). */
function pngSize(path: string): { width: number; height: number } {
  const bytes = readFileSync(path);
  const signature = bytes.subarray(0, 8).toString("hex");
  if (signature !== "89504e470d0a1a0a") throw new Error(`${path} is not a PNG`);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function meta(list: ReturnType<typeof buildSeoMeta>, key: string): string | undefined {
  return list.find((m) => m.property === key || m.name === key)?.content;
}

describe("buildSeoMeta", () => {
  const list = buildSeoMeta({
    siteUrl: SITE,
    canonical: "https://lentes.ste-tellega.com/",
    title: "Título",
    description: "Descripción",
  });

  it("points og:image and twitter:image at an absolute URL of the real image", () => {
    expect(meta(list, "og:image")).toBe("https://lentes.ste-tellega.com/og-image.png");
    expect(meta(list, "twitter:image")).toBe("https://lentes.ste-tellega.com/og-image.png");
  });

  it("declares the image size and alt text so previews render without a fetch", () => {
    expect(meta(list, "og:image:width")).toBe(String(OG_IMAGE.width));
    expect(meta(list, "og:image:height")).toBe(String(OG_IMAGE.height));
    expect(meta(list, "og:image:alt")).toBeTruthy();
    expect(meta(list, "og:image:type")).toBe("image/png");
  });

  it("uses the large image card", () => {
    expect(meta(list, "twitter:card")).toBe("summary_large_image");
  });

  it("carries title, description, url, site name and locale", () => {
    expect(meta(list, "og:title")).toBe("Título");
    expect(meta(list, "twitter:title")).toBe("Título");
    expect(meta(list, "og:description")).toBe("Descripción");
    expect(meta(list, "twitter:description")).toBe("Descripción");
    expect(meta(list, "og:url")).toBe("https://lentes.ste-tellega.com/");
    expect(meta(list, "og:site_name")).toBe(SITE_NAME);
    expect(meta(list, "og:locale")).toBe("es_CL");
    expect(meta(list, "og:type")).toBe("website");
  });

  it("works when the site URL has no trailing slash", () => {
    const noSlash = buildSeoMeta({ siteUrl: "https://x.cl", canonical: "https://x.cl/", title: "t", description: "d" });
    expect(meta(noSlash, "og:image")).toBe("https://x.cl/og-image.png");
  });

  it("never emits an entry without content", () => {
    for (const entry of list) expect(entry.content, JSON.stringify(entry)).toBeTruthy();
  });
});

describe("buildWebsiteJsonLd", () => {
  const data = buildWebsiteJsonLd(SITE);

  it("describes the site as a schema.org WebSite", () => {
    expect(data["@context"]).toBe("https://schema.org");
    expect(data["@type"]).toBe("WebSite");
    expect(data.name).toBe(SITE_NAME);
    expect(data.url).toBe(SITE);
    expect(data.inLanguage).toBe("es-CL");
  });

  it("has a search action whose URL the catalog actually reads as a search", () => {
    const template = data.potentialAction.target.urlTemplate;
    expect(data.potentialAction["@type"]).toBe("SearchAction");
    expect(data.potentialAction["query-input"]).toBe("required name=search_term_string");
    expect(template).toContain("{search_term_string}");

    const filled = new URL(template.replace("{search_term_string}", "ray ban"));
    expect(filled.origin + "/").toBe(SITE);
    expect(parseCatalogUrl(filled.search).q).toBe("ray ban");
  });
});

describe("serializeJsonLd", () => {
  it("cannot close the surrounding <script> tag", () => {
    const out = serializeJsonLd({ name: "</script><script>alert(1)</script>" });
    expect(out).not.toContain("</script");
    expect(out).not.toContain("<");
    expect(JSON.parse(out).name).toBe("</script><script>alert(1)</script>");
  });

  it("round-trips the website data", () => {
    const data = buildWebsiteJsonLd(SITE);
    expect(JSON.parse(serializeJsonLd(data))).toEqual(data);
  });
});

describe("public SEO files", () => {
  it("robots.txt allows crawling and names the sitemap", () => {
    const robots = readFileSync(publicFile("robots.txt"), "utf8");
    expect(robots).toMatch(/^User-agent: \*$/m);
    expect(robots).not.toMatch(/^Disallow: \/\s*$/m);
    expect(robots).toMatch(/^Sitemap: https:\/\/lentes\.ste-tellega\.com\/sitemap\.xml$/m);
  });

  it("sitemap.xml is valid XML that lists the home page", () => {
    const xml = readFileSync(publicFile("sitemap.xml"), "utf8");
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    expect(doc.getElementsByTagName("parsererror")).toHaveLength(0);
    expect(doc.documentElement.namespaceURI).toBe("http://www.sitemaps.org/schemas/sitemap/0.9");
    const locs = Array.from(doc.getElementsByTagName("loc")).map((n) => n.textContent);
    expect(locs).toEqual([SITE]);
  });

  it("og-image.png is a real 1200x630 PNG", () => {
    expect(pngSize(publicFile(OG_IMAGE.path.slice(1)))).toEqual({ width: 1200, height: 630 });
    expect(OG_IMAGE).toMatchObject({ width: 1200, height: 630 });
  });

  it("apple-touch-icon.png is a real 180x180 PNG", () => {
    expect(pngSize(publicFile("apple-touch-icon.png"))).toEqual({ width: 180, height: 180 });
  });
});
