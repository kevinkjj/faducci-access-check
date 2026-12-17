'use strict';
const $=s=>document.querySelector(s),nav=[...document.querySelectorAll('nav button')];
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const cash=n=>'A$'+(n/100).toFixed(2);
const date=v=>new Date(v).toLocaleString('zh-CN',{timeZone:'Australia/Melbourne',hour12:false});
const sum=(arr,f)=>arr.reduce((n,x)=>n+f(x),0);
const row=(k,v)=>'<div class="row">'+esc(k)+'<b>'+esc(v)+'</b></div>';
const options=items=>items.map(i=>'<option>'+esc(i)+'</option>').join('');
const item=(t,v)=>'<div class="metric">'+t+'<b>'+esc(v)+'</b></div>';
const dialog=$('dialog'), view=$('#view'),search=$('#search'),stage=$('#stage'),range=$('#range');
let data,page=0,pending,busy=false;
const status=r=>r.refunded?'已退款':r.events?.at(-1)?.label||'待发货';
const recent=()=>data.orders.filter(o=>!+range.value||Date.parse(o.created)>=Date.now()-86400000*Number(range.value));
const match=(...fields)=>fields.join(' ').toLowerCase().includes(search.value.trim().toLowerCase());
function report(){
 const orders=recent(),sales=orders.filter(o=>!o.receipt.refunded);
 const gross=sum(orders,o=>o.receipt.total),net=sum(sales,o=>o.receipt.total);
 const products=new Map();
 for(const {receipt:r} of sales)for(const l of r.lines){
   const key=l.name+' · '+l.type+' '+l.size;
   products.set(key,(products.get(key)||0)+l.qty);
 }
 const sorted=[...products].sort((a,b)=>b[1]-a[1]);
 const days=new Map();
 for(const o of sales){
   const day=new Date(o.created).toLocaleDateString('sv-SE',{timeZone:'Australia/Melbourne'});
   days.set(day,(days.get(day)||0)+o.receipt.total);
 }
 return '<div class="grid">'+item('模拟净额',cash(net))+item('下单金额',cash(gross))+item('已退款',cash(gross-net))+item('有效订单 / 总单数',sales.length+' / '+orders.length)+'</div>'+
 '<article><h2>订单处理</h2>'+[...data.stages,'已退款'].map(s=>'<button class="filter" data-filter="'+s+'">'+s+' · '+orders.filter(o=>status(o.receipt)===s).length+'</button>').join('')+
 row('有效客单价',cash(sales.length?Math.round(net/sales.length):0))+row('含运费',cash(sum(sales,o=>o.receipt.fee)))+
 row('用券优惠',cash(sum(sales,o=>o.receipt.coupon?.saving||0)))+row('积分抵扣',cash(sum(sales,o=>o.receipt.reward?.discount||0)))+
 '<p>按下单时间统计全部模拟订单，含历史测试单。净额含运费，剔除已退款订单。时间按墨尔本显示。</p></article>'+
 '<article><h2>每日模拟净额</h2>'+([...days].map(([day,v])=>row(day,cash(v))+'<progress class="bar" max="'+Math.max(1,...days.values())+'" value="'+v+'"></progress>').join('')||'暂无销售')+'</article>'+
 '<article><h2>商品销量</h2>'+(sorted.map(([name,n])=>row(name,n+' 件')).join('')||'暂无销量')+'</article>';
}
function order(o){
 const {receipt:r,id,number}=o,events=r.events||[],next=events.length+1,parcel=events[0];
 const form=r.refunded||next>=data.stages.length?'':'<form data-order="'+esc(id)+'" data-step="'+next+'">'+
 (!parcel?'<label>模拟承运商<select name="carrier">'+options(['澳洲邮政','顺丰','DHL','其他'])+'</select></label><label>测试运单号<input name="tracking" maxlength="38" pattern="[A-Za-z0-9\\-]{1,38}" placeholder="留空自动生成 · 请勿填真实运单"></label>':'')+
 '<button class="go">'+(parcel?'更新为'+data.stages[next]:'模拟发货')+'</button></form>';
 return '<details><summary><em>'+esc(status(r))+'</em>'+esc(id)+'<small>'+date(o.created)+' · '+cash(r.total)+'<br>'+esc(number)+'</small></summary>'+
 r.lines.map(l=>row(l.name+' '+l.type+' '+l.size+' × '+l.qty,cash(l.price*l.qty))).join('')+
 row('商品小计',cash(r.subtotal))+row('原运费',cash(r.coupon?.code==='post'?r.coupon.saving:r.fee))+
 (r.coupon?row(r.coupon.name,'−'+cash(r.coupon.saving)):'')+(r.reward?.used?row('积分抵扣','−'+cash(r.reward.discount)):'')+
 row('模拟订单金额',cash(r.total))+(r.payment?row('模拟流水',r.payment.reference):'')+
 (r.delivery?row(r.delivery.label,r.delivery.weight+' g')+'<p>'+esc(r.delivery.destination)+'</p>':'<p>历史订单未记录配送方式</p>')+
 (parcel?row(parcel.carrier+'（模拟）',parcel.tracking):'')+events.map(e=>row(e.label,date(e.at))).join('')+
 (r.refunded?row('模拟全额退款',date(r.refunded)):'')+form+(!r.refunded&&r.reward?'<button data-refund="'+esc(id)+'">模拟全额退款</button>':'')+'</details>';
}
function member(m){
 const tags=['普通','重点关注','待跟进','已跟进'];
 return '<details><summary><em>'+esc(m.tag||'普通')+'</em>'+esc(m.number)+'<small>'+m.level+' · '+(m.linked?'已绑定官网':'未绑定官网')+' · '+m.count+' 笔订单</small></summary>'+
 row('加入时间',date(m.joined))+row('测试积分余额',m.balance)+row('等级累计消费',cash(m.spend))+
 '<button data-customer="'+esc(m.number)+'">查看该会员订单</button><form data-person="'+esc(m.number)+'"><label>跟进标签<select name="tag">'+tags.map(t=>'<option '+(m.tag===t?'selected':'')+'>'+t+'</option>').join('')+'</select></label>'+
 '<label>内部备注<textarea maxlength="160" rows="3" name="note" placeholder="仅测试后台可见，请勿填写真实隐私信息">'+esc(m.note)+'</textarea></label><button class="go">保存会员备注</button></form></details>';
}
function card(c){
 const hits=recent().filter(o=>o.receipt.coupon?.code===c.code&&!o.receipt.refunded);
 return '<article><em>'+(c.enabled?'启用中':'已暂停')+'</em><h2>'+c.name+' · '+c.value+'</h2><p>'+c.rule+'</p>'+row('有效核销',hits.length+' 次')+row('优惠合计',cash(sum(hits,o=>o.receipt.coupon.saving)))+
 '<button data-code="'+c.code+'" class="'+(c.enabled?'':'go')+'">'+(c.enabled?'暂停使用':'恢复使用')+'</button></article>';
}
function render(){
 nav.forEach((b,i)=>b.setAttribute('aria-pressed',i===page));
 range.hidden=page===2;stage.hidden=page!==1;search.hidden=page!==1&&page!==2;
 search.placeholder=page===1?'订单号、运单号、会员号或商品':'会员号、等级、标签或备注';
 let html;
 if(page===0)html=report();
 if(page===1)html=recent().filter(({receipt:r,number,id})=>(!stage.selectedIndex||stage.value===status(r))&&match(id,number,r.payment?.reference,r.events?.[0]?.tracking,...r.lines.map(l=>l.name))).map(order).join('');
 if(page===2)html='<p>全部测试会员 '+data.members.length+' 人 · 备注只在运营后台可见</p>'+(data.members.filter(m=>match(m.number,m.level,m.tag||'普通',m.note)).map(member).join('')||'没有匹配的会员');
 if(page===3)html='<p>开关对所有测试会员生效。时段仅筛选核销统计。每人每种限用一次，退款后重新核算。</p>'+data.cards.map(card).join('');
 view.innerHTML=html||'<article>没有符合条件的订单。</article>';
}
function change(i){
 page=i;search.value='';stage.selectedIndex=0;render();
}
function promptAction(title,desc,payload){
 $('#question').textContent=title;$('#desc').textContent=desc;
 pending=payload;dialog.showModal();
}
async function api(body){
 const r=await fetch('/member/ops',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 if(!r.ok)throw new Error(({401:'请先在微信会员中心登录管理员账户。',403:'此账号没有运营权限。',409:'记录已变化，请刷新后重试。',400:'请检查输入内容。'})[r.status]||'请求未确认，请刷新核对。');
 return r.json();
}
async function refresh(payload){
 if(busy)return;
 busy=true;$('#reload').disabled=true;

 try{
  if(payload)await api(payload);
  data=await api({action:'list'});
  if(!stage.options.length)stage.innerHTML=options(['全部状态',...data.stages,'已退款']);
  $('#app').hidden=false;render();
  if(payload?.id||payload?.number)for(const d of view.querySelectorAll('details')){
   if(d.querySelector('summary').textContent.includes(payload.id||payload.number))d.open=true;
  }
  $('#msg').textContent=(payload?'已保存 · ':'')+'更新于 '+date(Date.now());
 }catch(e){
  view.replaceChildren();$('#app').hidden=true;data=null;
  $('#msg').textContent=e instanceof TypeError?'连接异常，请刷新核对。':e.message;
 }finally{busy=false;$('#reload').disabled=false}
}
nav.forEach((b,i)=>b.onclick=()=>{if(i===2||page===2)range.selectedIndex=0;change(i)});
search.oninput=stage.onchange=range.onchange=render;
$('#reload').onclick=()=>refresh();
view.onclick=e=>{
 const b=e.target.closest('button');if(!b||busy)return;
 const {filter,customer,code,refund}=b.dataset;
 if(refund)promptAction('确认模拟全额退款？',refund+' · 将停止物流更新，冲销测试积分并重算等级及用券资格，不涉及真实退款。',{action:'refund',id:refund});
 if(filter){change(1);stage.value=filter;render()}
 if(customer){change(1);range.selectedIndex=0;search.value=customer;render()}
 if(code){
  const c=data.cards.find(x=>x.code===code);
  promptAction((c.enabled?'暂停':'恢复')+c.name+'？','此操作影响所有测试会员的后续结账，已完成的订单保持不变。',{action:'coupon',code,enabled:!c.enabled});
 }
};
view.onsubmit=e=>{
 e.preventDefault();if(busy)return;
 const f=e.target,{person,order,step}=f.dataset,values=Object.fromEntries(new FormData(f));
 if(person)return refresh({action:'note',number:person,...values});
 promptAction('确认更新为'+data.stages[step]+'？',order+' · 仅更新模拟物流，会员可以看到进度。',{action:'advance',id:order,step:Number(step),...values});
};
$('#cancel').onclick=()=>dialog.close();
$('#confirm').onclick=()=>{dialog.close();refresh(pending)};
window.addEventListener('pagehide',()=>{dialog.close();view.replaceChildren();$('#app').hidden=true;data=null});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
refresh();
