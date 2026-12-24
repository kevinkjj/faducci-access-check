"use strict";
const el=(id)=>document.getElementById(id);
const money=cents=>"A$"+(cents/100).toFixed(2);
const ticket=new URLSearchParams(location.hash.slice(1)).get("sandbox");
const say=(title,message,ok=false)=>{
  el("title").textContent=title;
  el("status").textContent=message;
  el("status").className=ok?"ok":"";
};
let card,checkout,locked=false;
window.addEventListener("securitypolicyviolation",event=>{
  if(!["frame-src","form-action"].includes(event.effectiveDirective))return;
  let host="local";
  try{host=new URL(event.blockedURI).hostname;}catch{}
  if(location.hostname==="localhost")console.warn("Card policy",event.effectiveDirective,host);
  const blocked=el("blocked");
  blocked.hidden=false;
  blocked.textContent="验证窗口加载受限，请关闭此页，返回购物车查询付款状态。";
  if(location.hostname==="localhost")blocked.textContent+=" "+event.effectiveDirective+" "+host;
});
async function send(action,extra={}) {
  const r=await fetch("/api/card/"+action,{
    method:"POST",headers:{"Content-Type":"application/json"},redirect:"error",
    body:JSON.stringify({environment:"sandbox",ticket,...extra}),
    credentials:"omit",cache:"no-store",signal:AbortSignal.timeout?.(70000)
  });
  if (!r.ok) throw Error(String(r.status));
  const data=await r.json();
  if (data.environment!=="sandbox" || data.ticket!==ticket || data.currency!=="AUD" ||
      !Array.isArray(data.items) || data.items.length<1 || data.items.length>30 ||
      !["pickup","shipping"].includes(data.fulfillment)) throw Error("invalid");
  let subtotal=0;
  for (const line of data.items) {
    if (!Number.isSafeInteger(line.quantity) || line.quantity<1 || line.quantity>20 ||
        !Number.isSafeInteger(line.priceCents) || line.priceCents<=0) throw Error("invalid");
    subtotal+=line.quantity*line.priceCents;
  }
  if(data.subtotal!==subtotal || data.shipping!==(data.fulfillment==="shipping" && subtotal<6000 ? 995:0) ||
    data.total!==subtotal+data.shipping || (checkout && (data.total!==checkout.total ||
      data.fulfillment!==checkout.fulfillment))) throw Error("invalid");
  return data;
}
function display(data) {
  el("lines").replaceChildren();
  for(const item of data.items){
    const row=document.createElement("div"),label=document.createElement("span"),
      size=document.createElement("small"),cost=document.createElement("strong");
    row.className="line";
    label.textContent=item.name;
    size.textContent=item.size+" × "+item.quantity;
    label.append(size);
    cost.textContent=money(item.priceCents*item.quantity);
    row.append(label,cost);
    el("lines").append(row);
  }
  el("method").textContent=data.fulfillment==="pickup"?"Box Hill 门店自取":"澳洲配送";
  el("fee").textContent=data.shipping?money(data.shipping):"免费";
  el("total").textContent=money(data.total);
  el("summary").hidden=false;
}
function report(error) {
  el("form").hidden=true;
  el("again").hidden=false;
  if(error.message==="409") say("请重新核对商品","价格或库存有变化，请回到购物车核对后再试。");
  else if(error.message==="404")say("没有找到测试记录","请从购物车重新开始。");
  else if(error.message==="429")say("已达到测试限额","请稍后再试。");
  else if(error.message==="component")say("Square 组件暂时无法加载","请刷新本页后再试。尚未提交付款。");
  else say("暂未确认测试结果","请先重新查询付款状态，避免重复提交。");
}
async function present(data) {
  checkout=data;
  display(data);
  el("form").hidden=true;
  el("again").hidden=true;
  if (data.status==="paid" && data.verified===true && data.receipt) {
    say("测试付款已核实","Square 已确认 "+money(data.total)+"。未实际扣款或发货，可关闭本页返回 App。",true);
    return;
  }
  if (["failed","expired","canceled","refunded"].includes(data.status)){
    say(({failed:"测试付款未通过",expired:"本次测试已过期",canceled:"本次测试已取消",refunded:"测试款已退回"})[data.status],
      "请回到 App 查询状态后再试。");
    return;
  }
  if(data.status!=="ready"){
    say("正在核实付款","请稍后查询。无需再次输入测试卡。");
    el("again").hidden=false;
    return;
  }
  if(!data.appId?.startsWith("sandbox-") || !data.location) throw Error("invalid");
  say("测试银行卡付款","正在加载 Square 官方组件…");
  el("pay").disabled=true;
  el("pay").textContent="模拟付款 "+money(data.total);
  el("form").hidden=false;
  if(!card){
    try {
      if(!window.Square)await new Promise((resolve,reject)=>{
        const script=document.createElement("script");
        const timer=setTimeout(reject,18000);
        script.src="https://sandbox.web.squarecdn.com/v1/square.js";
        script.onload=()=>{clearTimeout(timer);resolve();};
        script.onerror=()=>{clearTimeout(timer);reject();};
        document.head.append(script);
      });
      const payments=window.Square.payments(data.appId,data.location);
      const form=await payments.card();
      await form.attach("#card");
      card=form;
    } catch {throw Error("component");}
  }
  say("测试银行卡付款","请核对商品和金额，再使用 Square 测试卡。");
  el("pay").disabled=false;
}
async function status(){
  if(locked)return;
  locked=true;
  el("again").disabled=true;
  try {await present(await send("status"));}
  catch(e){report(e);}
  finally {locked=false;el("again").disabled=false;}
}
el("again").onclick=status;
async function tokenize(options) {
  let timer;
  try {
    return await Promise.race([card.tokenize(options),new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error("timeout")),240000);
    })]);
  } finally {clearTimeout(timer);}
}
el("pay").onclick=async()=>{
  if(locked || !card || checkout?.status!=="ready" || el("pay").disabled)return;
  locked=true;
  el("pay").disabled=true;
  say("验证测试卡","请保持本页打开…");
  try {
    const result=await tokenize({amount:(checkout.total/100).toFixed(2),currencyCode:"AUD",intent:"CHARGE",
      customerInitiated:true,sellerKeyedIn:false,
      billingContact:{givenName:"Sandbox",familyName:"Buyer",countryCode:"AU",postalCode:"3128",city:"Box Hill",state:"VIC"}});
    if(result.status!=="OK" || !result.token?.startsWith("cnon:")){
      say("未能验证测试卡","请检查测试卡资料。尚未提交付款。");
      el("pay").disabled=false;
      return;
    }
    say("正在核对付款","正在核实当前库存和 Square 的付款结果，请勿重复提交。");
    await present(await send("pay",{source:result.token}));
  } catch(e){report(e);}
  finally{locked=false;}
};
if(!ticket || !/^[0-9a-f]{64}$/.test(ticket)) say("请先从购物车开始","本页仅用于 Square 沙盒测试。");
else status();
