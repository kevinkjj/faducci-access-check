"use strict";
const by = (id) => document.getElementById(id);
const show = (title, detail) => {
  by("title").textContent = title;
  by("detail").textContent = detail;
};
const key = new URLSearchParams(location.hash.slice(1)).get("quote");
const money = (cents) => "A$" + (cents / 100).toFixed(2);
async function verifyReturn() {
  by("summary").hidden = true;
  by("again").hidden = true;
  if (!key || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(key)) {
    show(
      "没有可核对的测试记录",
      "请先在购物车核对价格和库存，再点「测试返回和查单」。本页不能查询正式订单。",
    );
    return;
  }
  show("正在查单", "正在向新加坡测试服务重新核对记录…");
  try {
    const r = await fetch("/api/checkout/preview/verify", {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requestId: key }),
      signal: AbortSignal.timeout?.(18000),
    });
    if (r.status === 404) {
      show(
        "测试记录不存在或已过期",
        "请返回选豆并重新核价。没有创建正式订单。",
      );
      return;
    }
    if (!r.ok) throw Error();
    const q = await r.json();
    if (
      q.status !== "preview" ||
      q.currency !== "AUD" ||
      !["shipping", "pickup"].includes(q.fulfillment) ||
      ![q.subtotal, q.shipping, q.total].every(
        (n) => Number.isSafeInteger(n) && n >= 0,
      ) ||
      !q.subtotal ||
      q.shipping !==
        (q.fulfillment === "pickup" || q.subtotal >= 6000 ? 0 : 995) ||
      q.total !== q.subtotal + q.shipping
    )
      throw Error();
    by("amount").textContent = money(q.subtotal);
    by("fee").textContent = money(q.shipping);
    by("total").textContent = money(q.total);
    by("method").textContent =
      q.fulfillment === "pickup" ? "Box Hill 自取" : "澳洲配送";
    by("summary").hidden = false;
    show("已找回核价记录", "返回页面和核价查询均成功。未下单，未扣款。");
  } catch {
    show(
      "暂时无法查单",
      "网络或测试服务暂时不可用，请重试。这里不会发起支付。",
    );
  }
  by("again").hidden = false;
}
by("again").onclick = verifyReturn;
verifyReturn();
