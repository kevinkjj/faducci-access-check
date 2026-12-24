import { createServer } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { catalogue, locales, heroPath } from "./catalogue.mjs";
import { gateway, actions, paymentPage } from "./card-gateway.mjs";

function fail(status, code) {
  throw Object.assign(Error(code), { status, code });
}
const keys = (v, allowed) =>
  v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  Object.keys(v).every((k) => allowed.includes(k));
export function validate(cart) {
  if (
    !keys(cart, ["fulfillment", "items", "requestId"]) ||
    !["pickup", "shipping"].includes(cart.fulfillment) ||
    !Array.isArray(cart.items) ||
    !cart.items.length ||
    cart.items.length > 30 ||
    typeof cart.requestId !== "string" ||
    !/^[0-9a-f-]{36}$/.test(cart.requestId)
  )
    fail(400, "cart");
  const seen = new Set();
  for (const row of cart.items) {
    if (
      !keys(row, ["variantId", "priceCents", "quantity"]) ||
      typeof row.variantId !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(row.variantId) ||
      seen.has(row.variantId) ||
      !Number.isInteger(row.quantity) ||
      row.quantity < 1 ||
      row.quantity > 20 ||
      !Number.isSafeInteger(row.priceCents) ||
      row.priceCents < 1
    )
      fail(400, "cart");
    seen.add(row.variantId);
  }
}

export function quote(cart, products) {
  validate(cart);
  const variants = new Map(
    products.flatMap((p) => p.variants.map((v) => [v.id, v])),
  );
  let subtotal = 0;
  for (const item of cart.items) {
    const v = variants.get(item.variantId);
    if (
      !v ||
      v.priceCents !== item.priceCents ||
      (v.stock !== null && v.stock < item.quantity)
    )
      fail(409, "changed");
    subtotal += v.priceCents * item.quantity;
  }
  const shipping = cart.fulfillment === "pickup" || subtotal >= 6000 ? 0 : 995;
  return {
    status: "preview",
    currency: "AUD",
    fulfillment: cart.fulfillment,
    subtotal,
    shipping,
    total: subtotal + shipping,
  };
}

// Check public prices only. Never relay a preview credential, customer
// identifier, browser cookie or request ID to the merchant service.
export async function shopQuote(cart, request=fetch) {
  validate(cart);
  const {fulfillment,items}=cart;
  const response=await request("https://faducci.com.au/api/app-checkout/quote",{
    redirect:"error",signal:AbortSignal.timeout(22000),method:"POST",
    headers:{Origin:"https://faducci.com.au","Content-Type":"application/json"},
    body:JSON.stringify({locale:"zh-Hans",fulfillment,items:items.map(({variantId,quantity,priceCents})=>({variantId,quantity,priceCents}))}),
  });
  if(response.status===409)fail(409,"changed");
  if(!response.ok)throw Error("Price check unavailable");
  const r=await response.json();
  const preview=quote(cart,[{variants:items.map(v=>({id:v.variantId,priceCents:v.priceCents,stock:null}))}]);
  if(r.member!==false || r.savedAddress!==false || !Array.isArray(r.items)|| r.items.length!==items.length ||
      items.some((e,i)=>Object.keys(e).some(k=>e[k]!==r.items[i]?.[k])) ||
      ["fulfillment","currency","total","subtotal","shipping"].some(k=>r[k]!==preview[k]))
    throw Error("Unexpected price check");
  return {...preview,source:"store",priceCheck:"origin"};
}

async function body(req) {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json")
    fail(415, "json");
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    if ((size += chunk.length) > 8192) fail(413, "size");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    fail(400, "json");
  }
}

// All sessions and estimates are temporary, unrelated to the shop's real accounts.
export function app({ source = catalogue(), clock = Date.now, cardAction = gateway(), priceCheck = null } = {}) {
  const sessions = new Map(),
    estimates = new Map(),
    limits = new Map();
  const html = readFileSync(new URL("./preview.html", import.meta.url));
  const js = readFileSync(new URL("./preview.js", import.meta.url));
  const returnPage = readFileSync(new URL("./return.html", import.meta.url));
  const returnScript = readFileSync(new URL("./return.js", import.meta.url));
  const payScript = readFileSync(new URL("./pay.js", import.meta.url));
  const payPage = paymentPage(readFileSync(new URL("./pay.html", import.meta.url)),payScript);
  function remember(map, key, value, max = 1000) {
    if (map.size >= max) map.delete(map.keys().next().value);
    map.set(key, value);
  }
  function recent(map, key) {
    const row = map.get(key);
    if (row && row.expires > clock()) return row;
    map.delete(key);
  }
  let limitUntil = 0;
  return createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    );
    const send = (status, data, type = "application/json; charset=utf-8") => {
      res.writeHead(status, { "Content-Type": type });
      res.end(Buffer.isBuffer(data) ? data : JSON.stringify(data));
    };
    try {
      const { pathname: path, searchParams: params } = new URL(
        req.url,
        "http://localhost",
      );
      const get = req.method === "GET" || req.method === "HEAD",
        post = req.method === "POST";
      if (get && path === "/healthz")
        return send(200, {
          ok: true,
          service: "faducci-mobile",
          preview: true,
          returnCheck: true,
          browse: true,
          sandboxCard: !!cardAction,
          shopQuotes: !!priceCheck,
        });
      if (get && path === "/")
        return send(200, html, "text/html; charset=utf-8");
      if (get && path === "/preview.js")
        return send(200, js, "text/javascript; charset=utf-8");
      if (get && path === "/pay") {
        res.setHeader("Content-Security-Policy", payPage.policy);
        res.setHeader("Permissions-Policy", "camera=(),microphone=(),geolocation=()");
        return send(200, payPage.page, "text/html; charset=utf-8");
      }
      if (get && path === "/pay.js")
        return send(200, payScript, "text/javascript; charset=utf-8");
      if (get && path === "/checkout/complete")
        return send(200, returnPage, "text/html; charset=utf-8");
      if (get && path === "/return.js")
        return send(200, returnScript, "text/javascript; charset=utf-8");
      if (get && path === "/robots.txt")
        return send(
          200,
          Buffer.from("User-agent: *\nDisallow: /\n"),
          "text/plain",
        );
      if (get && path === "/api/browse") {
        // An optional early view. The live request always runs independently.
        const cards = await source.browse().catch(() => []);
        return send(200, { cards });
      }
      if (get && path === "/api/products") {
        const lang = params.get("locale") || "en";
        if (!locales.includes(lang)) fail(400, "locale");
        return send(200, await source.list(lang));
      }
      if (get && path === "/api/editions")
        return send(200, {
          heroImage: await source.hero().catch(() => null),
          featured: null,
        });
      if (get && (path.startsWith("/api/pack/") || heroPath.test(path))) {
        const asset = await source.media(path);
        if (!asset) fail(404, "image");
        if (path.startsWith("/api/pack/"))
          res.setHeader("Cache-Control", "public, max-age=86400, immutable");
        return send(200, asset.bytes, asset.type);
      }
      if (!post) fail(404, "route");
      if (
        req.headers.origin &&
        req.headers.origin !== "https://" + req.headers.host &&
        !(
          req.headers.origin === "http://" + req.headers.host &&
          /^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host)
        )
      )
        fail(403, "origin");
      if (clock() >= limitUntil) {
        limits.clear();
        limitUntil = clock() + 60000;
      }
      const ip = String(
        req.headers["x-forwarded-for"] || req.socket.remoteAddress,
      )
        .split(",")
        .at(-1)
        .trim();
      const count = (limits.get(ip) || 0) + 1;
      remember(limits, ip, count, 2048);
      if (count > 30) fail(429, "rate");
      if (path.startsWith("/api/card/")) {
        const action = path.slice("/api/card/".length);
        if (!actions.includes(action)) fail(404,"route");
        if (!cardAction) return send(503,{error:"offline"});
        if (params.size || req.headers.authorization ||
            (action==="pay" && !req.headers.origin)) fail(403,"origin");
        const input = await body(req);
        const keysAllowed = ["environment","ticket",
          ...(action==="start"?["items","fulfillment"]:action==="pay"?["source"]:[])];
        if (!keys(input,keysAllowed) || input.environment!=="sandbox" ||
          !/^[0-9a-f]{64}$/.test(input.ticket) || typeof input.ticket!=="string") fail(400,"input");
        if (action==="start") validate({requestId:randomUUID(),items:input.items,fulfillment:input.fulfillment});
        if (action==="pay" && (typeof input.source!=="string" ||
          !/^cnon:[A-Za-z0-9_.:-]{5,180}$/.test(input.source))) fail(400,"input");
        const result=await cardAction(action,input);
        return send(result.status,result.data);
      }
      if (
        ![
          "/api/trial/start",
          "/api/trial/me",
          "/api/trial/close",
          "/api/checkout/preview",
          "/api/checkout/preview/verify",
        ].includes(path)
      )
        fail(404, "route");
      const data = await body(req);
      if (path === "/api/trial/start") {
        if (!keys(data, [])) fail(400, "input");
        const token = randomBytes(32).toString("hex");
        remember(sessions, token, { expires: clock() + 1800000, history: [] });
        return send(201, { token, expiresIn: 1800 });
      }
      const token = req.headers.authorization?.match(
        /^Bearer ([0-9a-f]{64})$/,
      )?.[1];
      const member = token ? recent(sessions, token) : null;
      if (
        !member &&
        (req.headers.authorization !== undefined ||
          path.startsWith("/api/trial/"))
      )
        fail(401, "expired");
      if (path === "/api/trial/me")
        return send(200, { history: member.history });
      if (path === "/api/trial/close") {
        sessions.delete(token);
        return send(200, { closed: true });
      }
      if (
        !data ||
        typeof data.requestId !== "string" ||
        !/^[0-9a-f-]{36}$/.test(data.requestId)
      )
        fail(400, "id");
      const key = (token || "guest") + ":" + data.requestId;
      const stored = recent(estimates, key);
      if (path === "/api/checkout/preview/verify") {
        if (!stored) fail(404, "unknown");
        return send(200, stored.result);
      }
      validate(data);
      const fingerprint = JSON.stringify(data);
      function replay(entry) {
        if (entry.fingerprint !== fingerprint) fail(409, "changed");
        return send(200, entry.result);
      }
      if (stored) return replay(stored);
      const current = priceCheck ? await priceCheck(data) : await source.list("en", true);
      if (member && recent(sessions, token) !== member) fail(401, "expired");
      const other = recent(estimates, key);
      if (other) return replay(other);
      const result = {
        ...(priceCheck ? current : quote(data, current.products)),
        reference: randomUUID(),
        source: current.source,
      };
      remember(estimates, key, {
        fingerprint,
        result,
        expires: clock() + 600000,
      });
      if (member) member.history = [result, ...member.history.slice(0, 9)];
      return send(200, result);
    } catch (e) {
      if ([400, 401, 403, 404, 409, 413, 415, 429].includes(e.status))
        return send(e.status, { error: e.code });
      console.warn("Preview data unavailable");
      return send(503, { error: "unavailable" });
    }
  });
}

if (import.meta.main) {
  const server = app({priceCheck:shopQuote});
  server.listen(
    Number(process.env.PORT || 10000),
    process.env.PREVIEW_LOCAL === "1" ? "127.0.0.1" : "0.0.0.0",
    () =>
      console.log(
        "Catalogue and return check listening on",
        server.address().port,
      ),
  );
  process.once("SIGTERM", () => server.close());
}
