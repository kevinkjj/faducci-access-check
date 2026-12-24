import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";
import { readFileSync } from "node:fs";
import { app, quote } from "../server.mjs";
import { catalogue, cleanProducts, imageSource } from "../catalogue.mjs";

const products = [
  {
    id: "bean",
    name: "Bean",
    variants: [{ id: "pack", priceCents: 3000, stock: 3 }],
  },
];
test("the deployed entry point serves the return page and recheck script", async (t) => {
  const server = app({ source: {} });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  const get = async (path) => {
    const r = await fetch(origin + path);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "no-store");
    return r.text();
  };
  assert.equal(JSON.parse(await get("/healthz")).returnCheck, true);
  assert.match(await get("/"), /id="check-return"/);
  assert.match(await get("/preview.js"), /checkout\/complete/);
  assert.match(await get("/checkout/complete?status=paid"), /返回与查单测试/);
  assert.match(await get("/return.js"), /checkout\/preview\/verify/);
});
const cart = (quantity = 1) => ({
  requestId: randomUUID(),
  items: [{ variantId: "pack", quantity, priceCents: 3000 }],
  fulfillment: "shipping",
});
test("the return page only accepts a server-verified test quote", async () => {
  const script = readFileSync(new URL("../return.js", import.meta.url), "utf8");
  const ticket = randomUUID();
  async function render(hash, reply) {
    const dom = {},
      calls = [];
    await runInNewContext(script, {
      URLSearchParams,
      AbortSignal,
      location: { hash, search: "?status=paid&total=1" },
      document: {
        getElementById(id) {
          return (dom[id] ??= {});
        },
      },
      fetch: async (path, opt) => {
        calls.push([path, JSON.parse(opt.body)]);
        return reply;
      },
    });
    return { dom, calls };
  }
  const missing = await render("#status=paid");
  assert.deepEqual(missing.calls, []);
  assert.equal(missing.dom.summary.hidden, true);
  const hash = "#quote=" + ticket;
  const q = quote(cart(), products);
  const ok = await render(hash, Response.json(q));
  assert.deepEqual(ok.calls, [
    ["/api/checkout/preview/verify", { requestId: ticket }],
  ]);
  assert.equal(ok.dom.total.textContent, "A$39.95");
  assert.equal(ok.dom.summary.hidden, false);
  for (const r of [
    new Response("", { status: 404 }),
    Response.json({ ...q, total: 5 }),
    Response.json({ ...q, status: "paid" }),
    Response.json({ ...q, shipping: 10, total: 3010 }),
  ]) {
    assert.equal((await render(hash, r)).dom.summary.hidden, true);
  }
});
test("validates stock, price, shipping boundary and pickup", () => {
  assert.equal(quote(cart(), products).total, 3995);
  assert.equal(quote(cart(2), products).total, 6000);
  assert.equal(
    quote({ ...cart(), fulfillment: "pickup" }, products).total,
    3000,
  );
  for (const n of [0, 1.1, -1, 4, 21])
    assert.throws(() => quote(cart(n), products));
  const order = cart();
  order.items[0].priceCents = 5;
  assert.throws(() => quote(order, products), { status: 409 });
  order.items.push(order.items[0]);
  assert.throws(() => quote(order, products), { status: 400 });
  assert.throws(() =>
    quote({ ...cart(), email: "nobody@example.invalid" }, products),
  );
});
test("disallows unknown image origins, nulls invalid stock and duplicate ids fail closed", () => {
  for (const url of [
    "http://localhost/a",
    "https://faducci.com.au.bad.example/",
    "//example.org/a",
    "/api/account/me",
  ])
    assert.equal(imageSource(url), null);
  assert.throws(() => cleanProducts([products[0], products[0]], new Map()));
  assert.throws(() =>
    cleanProducts(
      [{ ...products[0], variants: [{ id: "test", priceCents: 2 }] }],
      new Map(),
    ),
  );
});
test("only the currently approved photo is served", async () => {
  const a = "/api/hero/image/" + randomUUID(),
    b = "/api/hero/image/" + randomUUID();
  let active = a;
  const source = catalogue({
    env: {},
    request: async (url) =>
      url.endsWith("current")
        ? Response.json({ url: active })
        : new Response("image", { headers: { "content-type": "image/webp" } }),
  });
  assert.equal(await source.hero(), a);
  assert.equal(await source.media(b), null);
  assert.equal((await source.media(a)).type, "image/webp");
  active = b;
  assert.equal(await source.media(a), null);
  assert.equal((await source.media(b)).type, "image/webp");
});
test("early cards cannot expose old prices, enable checkout or supply a quote", async (t) => {
  const urls = [];
  const source = catalogue({
    env: {},
    request: async (url) => {
      urls.push(url);
      const rows = url.endsWith("&snapshot=1") ? products : [{
        ...products[0],
        variants: [{ id: "pack", priceCents: 3500, stock: 0 }],
      }];
      return Response.json({ products: rows, mode: "live", checkoutEnabled: true });
    },
  });
  const server = app({ source });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  const read = async (path) => (await fetch(origin + path)).json();
  const early = await read("/api/browse");
  assert.deepEqual(early, {
    cards: [{ name: "Bean", image: null, category: "", omni: false }],
  });
  assert.deepEqual(await read("/api/browse"), early);
  assert.equal(urls.length, 1);
  assert.match(urls[0], /locale=zh-Hans&snapshot=1$/);
  const live = await read("/api/products?locale=zh-Hans");
  assert.equal(live.products[0].variants[0].stock, 0);
  const r = await fetch(origin + "/api/checkout/preview", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(cart()),
  });
  assert.equal(r.status, 409);
  assert.equal(urls.length, 3);
  assert.ok(urls.slice(1).every((url) => !url.includes("snapshot")));
});
test("a missing early view does not block live inventory", async (t) => {
  const server = app({
    source: catalogue({
      env: {},
      request: async (url) => url.endsWith("&snapshot=1")
        ? new Response("", { status: 404 })
        : Response.json({ products, mode: "live" }),
    }),
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  const read = async (path) => (await fetch(origin + path)).json();
  assert.deepEqual(await read("/api/browse"), { cards: [] });
  assert.equal((await read("/api/products")).products.length, 1);
});
test("repeat reads coalesce, fresh quote requires current inventory", async () => {
  let calls = 0;
  const source = catalogue({
    env: {},
    request: async () => {
      calls++;
      return Response.json({ products, mode: "live", checkoutEnabled: true });
    },
  });
  const [a] = await Promise.all([source.list("en"), source.list("en")]);
  assert.equal(calls, 1);
  assert.equal(a.checkoutEnabled, false);
  await source.list("en", true);
  assert.equal(calls, 2);
});
test("guest and test member previews are isolated, idempotent and never submit a payment", async (t) => {
  let now = 0,
    reads = 0;
  const server = app({
    source: {
      list: async (lang, fresh) => {
        assert.equal(fresh, true);
        reads++;
        return { products, source: "square" };
      },
    },
    clock: () => now,
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const base = "http://127.0.0.1:" + server.address().port;
  const post = async (path, data, token) => {
    const response = await fetch(base + "/api/" + path, {
      method: "POST",
      body: JSON.stringify(data),
      headers: {
        "content-type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
    });
    return { code: response.status, body: await response.json() };
  };
  const order = cart(),
    path = "checkout/preview";
  assert.equal((await post("checkout", order)).code, 404);
  const guest = await post(path, order);
  assert.equal(guest.code, 200);
  assert.equal(guest.body.status, "preview");
  assert.deepEqual(await post(path, order), guest);
  assert.equal(reads, 1);
  assert.equal(
    (await post(path, { ...order, fulfillment: "pickup" })).code,
    409,
  );
  assert.deepEqual(
    await post(path + "/verify", { requestId: order.requestId }),
    guest,
  );
  const token = (await post("trial/start", {})).body.token;
  assert.equal(
    (await post(path + "/verify", { requestId: order.requestId }, token)).code,
    404,
  );
  const [a, b] = await Promise.all([
    post(path, order, token),
    post(path, order, token),
  ]);
  assert.deepEqual(a, b);
  assert.notEqual(a.body.reference, guest.body.reference);
  assert.deepEqual((await post("trial/me", {}, token)).body.history, [a.body]);
  now = 601000;
  assert.equal(
    (await post(path + "/verify", { requestId: order.requestId })).code,
    404,
  );
  now = 1810000;
  assert.equal((await post(path, order, token)).code, 401);
});
