import { createHash } from "node:crypto";

export const site = "https://faducci.com.au";
export const locales = ["en", "zh-Hans", "zh-Hant", "ja", "ko"];
export const heroPath =
  /^\/api\/hero\/image\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const squareImageHost = "items-images-production.s3.us-west-2.amazonaws.com";
const isId = (value) => typeof value === "string" && idPattern.test(value);

export function imageSource(value) {
  if (!value || typeof value !== "string") return null;
  let url;
  try {
    url = new URL(value, site);
  } catch {
    return null;
  }
  if (url.username || url.password || url.hash) return null;
  if (
    url.origin === site &&
    /^\/api\/product-image(?:\/v\d+)?$/.test(url.pathname) &&
    url.searchParams.has("signature")
  )
    return url.href;
  if (url.origin === "https://" + squareImageHost) return url.href;
  return null;
}

// An image request selects a known product by content key. It never supplies a URL.
export function cleanProducts(rows, images) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 500)
    throw Error("Invalid shelf");
  const seen = new Set();
  return rows.map((p) => {
    if (
      !isId(p.id) ||
      !p.name ||
      !Array.isArray(p.variants) ||
      !p.variants.length
    )
      throw Error("Invalid product");
    const variants = p.variants.map((v) => {
      if (
        !isId(v.id) ||
        seen.has(v.id) ||
        !Number.isSafeInteger(v.priceCents) ||
        v.priceCents < 1 ||
        v.priceCents > 10000000 ||
        (v.stock !== null && (!Number.isSafeInteger(v.stock) || v.stock < 0))
      )
        throw Error("Invalid variant");
      seen.add(v.id);
      return {
        id: v.id,
        name: String(v.name || "Standard"),
        priceCents: v.priceCents,
        stock: v.stock,
      };
    });
    let image = null;
    const src = imageSource(p.image);
    if (src) {
      const key = createHash("sha256").update(src).digest("hex").slice(0, 32);
      images.set(key, src);
      image = "/api/pack/" + key;
    }
    return {
      id: p.id,
      name: String(p.name),
      description: String(p.description || ""),
      category: p.category || "",
      brand: p.brand || "",
      tags: Array.isArray(p.tags)
        ? p.tags.filter((t) => typeof t === "string")
        : [],
      originCountryCode: p.originCountryCode || null,
      omni: p.omni === true,
      image,
      variants,
    };
  });
}

export function catalogue({
  request = fetch,
  clock = Date.now,
} = {}) {
  const memory = new Map(),
    inflight = new Map(),
    images = new Map();
  async function cached(key, ttl, work, force = false) {
    const entry = memory.get(key);
    if (!force && entry && entry.until > clock()) return entry.value;
    if (!inflight.has(key)) {
      inflight.set(
        key,
        work()
          .then((value) => {
            memory.set(key, { value, until: clock() + ttl });
            return value;
          })
          .finally(() => inflight.delete(key)),
      );
    }
    return inflight.get(key);
  }
  async function publicData(lang, labelsOnly) {
    const endpoint =
      site + "/api/products?locale=" + lang + (labelsOnly ? "&snapshot=1" : "");
    const r = await request(endpoint, {
      redirect: "error",
      signal: AbortSignal.timeout(labelsOnly ? 3500 : 13000),
    });
    if (!r.ok) throw Error("Store catalogue unavailable");
    const data = await r.json();
    if (data.mode !== "live" || !data.products?.length)
      throw Error("No products");
    return data.products;
  }
  // A snapshot may be outdated. Expose display fields only and keep it
  // separate from both the live shelf and the quote inventory.
  async function browse() {
    const rows = await cached("browse:zh-Hans", 30000, () =>
      publicData("zh-Hans", true),
    );
    const products = cleanProducts(rows, images);
    while (images.size > 1200) images.delete(images.keys().next().value);
    return products.map(({ name, image, category, omni }) => ({
      name,
      image,
      category,
      omni,
    }));
  }
  async function list(lang, force = false) {
    if (!locales.includes(lang)) throw Error("Unsupported locale");
    const products = await cached("store:" + lang, 30000, () => publicData(lang, false), force);
    const clean = cleanProducts(products, images);
    while (images.size > 1200) images.delete(images.keys().next().value);
    return {
      mode: "live",
      source: "store",
      products: clean,
      previewEnabled: true,
      checkoutEnabled: false,
    };
  }
  async function hero() {
    const response = await request(site + "/api/hero/current", {
      redirect: "error",
      signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) throw Error("No hero");
    const { url } = await response.json();
    return typeof url === "string" && heroPath.test(url) ? url : null;
  }
  async function media(path) {
    let src;
    if (heroPath.test(path)) {
      if (path !== (await hero())) return null;
      src = site + path;
    } else {
      const key = path.slice("/api/pack/".length);
      if (!/^[a-f0-9]{32}$/.test(key)) return null;
      src = images.get(key);
      if (!src) return null;
    }
    const options = { redirect: "manual", signal: AbortSignal.timeout(12000) };
    let response = await request(src, options);
    if (
      response.status === 302 &&
      src.startsWith(site + "/api/product-image")
    ) {
      const fallback = imageSource(response.headers.get("location"));
      if (!fallback || new URL(fallback).hostname !== squareImageHost)
        return null;
      response = await request(fallback, options);
    }
    const type = response.headers.get("content-type")?.split(";")[0];
    if (!response.ok || !/^image\/(png|jpeg|webp|avif)$/.test(type))
      return null;
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 12000000) throw Error("Oversize media");
      chunks.push(chunk);
    }
    return { type, bytes: Buffer.concat(chunks) };
  }
  return { list, media, hero, browse };
}

