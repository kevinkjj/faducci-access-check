const by = (id) => document.getElementById(id);
const money = (n) => "A$" + (n / 100).toFixed(2);
const tag = (t, text) => {
  const e = document.createElement(t);
  e.textContent = text;
  return e;
};
const cart = new Map(),
  buttons = [];
let returnId;
function invalidateCheck() {
  returnId = null;
  by("check-return").hidden = true;
  by("result").textContent = "";
}
async function getShelf() {
  const delays = [0, 1500, 4000, 8000];
  for (const ms of delays) {
    if (ms) {
      by("info").textContent = "测试服务正在启动，正在重新连接…";
      await new Promise((resolve) => setTimeout(resolve, ms));
    }
    try {
      const res = await fetch("/api/products?locale=zh-Hans", {
        cache: "no-store",
        signal: AbortSignal.timeout?.(22000),
      });
      if ([502, 503, 504].includes(res.status)) continue;
      return res;
    } catch (err) {
      if (ms === 8000) throw err;
    }
  }
  throw Error("unavailable");
}
let busy = false,
  ready = false;
const available = (v) => Math.min(20, v.stock ?? 20);
function items() {
  return Array.from(cart.values(), ({ v, n }) => ({
    variantId: v.id,
    quantity: n,
    priceCents: v.priceCents,
  }));
}
function sync() {
  const rows = items();
  const count = rows.reduce((s, r) => s + r.quantity, 0);
  const subtotal = rows.reduce((s, r) => s + r.quantity * r.priceCents, 0);
  const fee =
    by("method").value === "pickup" || subtotal >= 6000 || !count ? 0 : 995;
  by("amount").textContent = money(subtotal);
  by("open").textContent = "购物车 (" + count + ")";
  by("open").disabled = !count || !ready;
  by("fee").textContent = money(fee);
  by("total").textContent = money(subtotal + fee);
  by("verify").disabled = busy || !count || !ready;
  by("test-pay").disabled = busy || !count || !ready;
  by("method").disabled = busy;
  by("close").disabled = busy;
  by("refresh").disabled = busy;
  for (const update of buttons) update();
  const lines = by("lines");
  lines.replaceChildren();
  for (const { name, v, n } of cart.values()) {
    const row = tag("div", "");
    row.className = "line";
    const label = tag("div", name);
    label.append(
      tag("br", ""),
      tag("small", v.name + " · " + money(v.priceCents)),
    );
    const counter = tag("div", "");
    counter.className = "row";
    for (const delta of [-1, 0, 1]) {
      const e = tag(
        delta ? "button" : "span",
        delta ? (delta > 0 ? "+" : "−") : String(n),
      );
      if (delta) {
        e.disabled = busy || (delta > 0 && n >= available(v));
        e.setAttribute("aria-label", (delta > 0 ? "增加" : "减少") + name);
        e.onclick = () => change(name, v, delta);
      }
      counter.append(e);
    }
    row.append(label, counter);
    lines.append(row);
  }
}
function change(name, v, delta) {
  if (busy || !ready) return;
  const n = (cart.get(v.id)?.n || 0) + delta;
  if (n > available(v)) return;
  if (n <= 0) cart.delete(v.id);
  else cart.set(v.id, { name, v, n });
  invalidateCheck();
  if (!cart.size) by("bag").close();
  sync();
}
function heading(product) {
  const e = tag("article", "");
  if (product.image) {
    const img = tag("img", "");
    img.alt = product.name;
    img.src = product.image;
    img.loading = "lazy";
    e.append(img);
  }
  e.append(
    tag("small", product.omni ? "OMNI" : product.category.toUpperCase()),
    tag("h2", product.name),
  );
  return e;
}
async function showNames(signal) {
  const res = await fetch("/api/browse", { cache: "no-store", signal });
  if (!res.ok) return;
  const { cards } = await res.json();
  if (signal.aborted || !cards?.length || by("shelf").childElementCount) return;
  by("shelf").replaceChildren(...cards.map(heading));
  by("info").textContent = "豆单预览 · 正在更新价格和库存，更新后可加购。";
}
function card(product) {
  const e = heading(product);
  const select = tag("select", "");
  select.setAttribute("aria-label", product.name + " 规格");
  for (const v of product.variants) {
    const opt = tag("option", v.name + " · " + money(v.priceCents));
    opt.disabled = !available(v);
    select.append(opt);
  }
  select.selectedIndex = Math.max(
    0,
    product.variants.findIndex((v) => available(v)),
  );
  const add = tag("button", "");
  add.className = "accent";
  const selected = () => product.variants[select.selectedIndex];
  const update = () => {
    const v = selected(),
      n = cart.get(v.id)?.n || 0;
    select.disabled = !available(v) || busy;
    add.disabled = !ready || busy || n >= available(v);
    add.textContent = !available(v)
      ? "已售罄"
      : n >= available(v)
        ? "已达库存上限"
        : n
          ? "再加一件 · 已选 " + n
          : "加入购物车";
  };
  buttons.push(update);
  select.onchange = update;
  add.onclick = () => change(product.name, selected(), 1);
  e.append(select, add);
  return e;
}
async function refresh() {
  if (busy) return;
  busy = true;
  ready = false;
  sync();
  const start = performance.now();
  by("info").textContent = "正在读取豆单，首次打开可能需要约一分钟…";
  const early = new AbortController();
  if (!by("shelf").childElementCount) {
    showNames(early.signal).catch(() => {});
  }
  try {
    const res = await getShelf();
    if (!res.ok) throw Error();
    const data = await res.json();
    if (!data.previewEnabled || data.checkoutEnabled !== false) throw Error();
    const products = data.products;
    const hasStock = (p) => p.variants.some(available);
    const variants = new Map(
      products.flatMap((p) =>
        p.variants.map((v) => [v.id, { v, name: p.name }]),
      ),
    );
    let changed = false;
    for (const [id, row] of cart) {
      const cur = variants.get(id);
      if (
        !cur ||
        available(cur.v) < row.n ||
        cur.v.priceCents !== row.v.priceCents
      ) {
        cart.delete(id);
        changed = true;
      } else cart.set(id, { ...cur, n: row.n });
    }
    buttons.length = 0;
    by("shelf").replaceChildren(
      ...products
        .sort((a, b) => Number(hasStock(b)) - Number(hasStock(a)))
        .map(card),
    );
    by("info").textContent =
      products.filter(hasStock).length +
      " 款有货 · 共 " +
      products.length +
      " 款 · " +
      ((performance.now() - start) / 1000).toFixed(1) +
      " 秒" +
      (changed ? " · 变价或缺货的商品已移出，请重新选择。" : "");
    invalidateCheck();
    ready = true;
  } catch {
    by("info").textContent = "暂时无法确认价格和库存，请刷新后再试。";
  } finally {
    early.abort();
    busy = false;
    sync();
  }
}
async function post(path, data) {
  const r = await fetch("/api/checkout/preview" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!r.ok) throw Error(String(r.status));
  return r.json();
}
by("verify").onclick = async () => {
  if (busy || !ready) return;
  invalidateCheck();
  const requestId = crypto.randomUUID();
  busy = true;
  sync();
  by("result").textContent = "正在向服务器核对库存和价格…";
  try {
    const result = await post("", {
      items: items(),
      requestId,
      fulfillment: by("method").value,
    });
    const check = await post("/verify", { requestId });
    if (
      check.status !== "preview" ||
      check.currency !== "AUD" ||
      check.fulfillment !== by("method").value ||
      check.reference !== result.reference ||
      money(check.total) !== by("total").textContent
    )
      throw Error("409");
    by("result").textContent =
      "核对通过 · " + money(check.total) + "。未下单，未扣款。";
    returnId = requestId;
    by("check-return").hidden = false;
  } catch (e) {
    by("result").textContent =
      e.message === "409"
        ? "商品价格或库存已变化，请关闭购物车后刷新。"
        : "核对未完成，请稍后重试。";
  } finally {
    busy = false;
    sync();
  }
};
fetch("/healthz", {cache:"no-store"}).then(r=>r.json()).then(h=>{
  if (h.preview===true && h.sandboxCard===true) by("test-pay").hidden=false;
}).catch(()=>{});
by("test-pay").onclick = async () => {
  if (busy || !ready || !cart.size) return;
  invalidateCheck();
  busy=true;
  sync();
  by("result").textContent="正在准备 Square 沙盒，请勿输入真实卡号…";
  const ticket=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");
  try {
    const res=await fetch("/api/card/start",{
      method:"POST",cache:"no-store",redirect:"error",credentials:"omit",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({ticket,environment:"sandbox",items:items(),fulfillment:by("method").value})
    });
    if (!res.ok) throw Error(String(res.status));
    const row=await res.json();
    if (row.ticket!==ticket || row.environment!=="sandbox" || row.status!=="ready" ||
        row.currency!=="AUD" || row.fulfillment!==by("method").value ||
        money(row.total)!==by("total").textContent) throw Error("409");
    location.assign("/pay#sandbox="+ticket);
  } catch(e) {
    by("result").textContent=e.message==="409"?"商品已变动，请刷新后再试。":"暂时无法开始测试，请稍后重试。";
  } finally {busy=false;sync();}
};
by("refresh").onclick = refresh;
by("check-return").onclick = () => {
  if (!returnId || !ready || busy) return;
  location.assign("/checkout/complete#quote=" + returnId);
};
by("method").onchange = () => {
  invalidateCheck();
  sync();
};
by("open").onclick = () => by("bag").showModal();
by("close").onclick = () => by("bag").close();
by("bag").oncancel = (e) => {
  if (busy) e.preventDefault();
};
refresh();
