const targetSku=new URLSearchParams(location.search).get('sku')
const hasTarget=/^[a-f0-9]{24}$/.test(targetSku||'')
const $=s=>document.querySelector(s), dlg=$('dialog'),panel=$('#panel')
const money=n=>'A$'+(n/100).toFixed(2)
const escapeText=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const available=p=>p.options.some(v=>v.ok)
const min=p=>Math.min(...p.options.filter(v=>v.ok||!available(p)).map(v=>v.price))
const picture=(p,css='')=>`<div class="picture ${css}"><img loading="lazy" src="https://faducci-cn-preview.onrender.com/images/${p.i}.webp" alt="${p.name}">${available(p)?'':'<small>已售罄</small>'}</div>`
const brand=p=>`<div class="brand">${p.brand} · ${p.type}</div>`
let category='全部',items=[],basket={},state,busy=false;
function list(){
 const q=$('#q').value.toLowerCase().trim(),sort=Number($('#sort').value)
 const data=items.filter(p=>(category==='全部'||p.type===category)&&(!$('#available').checked||available(p))&&[p.brand,p.name,p.notes,p.type,p.desc].join(' ').toLowerCase().includes(q))
 data.sort((a,b)=>sort?sort*(min(a)-min(b)):Number(available(b))-Number(available(a)))
 $('#total').textContent=data.length+' 款咖啡'
 $('#filters').innerHTML=['全部','奶咖豆','手冲豆','挂耳咖啡','全能烘焙'].map(t=>`<button aria-pressed="${category===t}">${t}</button>`).join('')
 $('#grid').innerHTML=data.map(p=>`<button class="card" data-id="${p.i}">${picture(p)}${brand(p)}<strong>${p.name}</strong><span class="notes">${p.notes}</span><span class="line"><b>${money(min(p))}${p.options.length>1?' 起':' · '+p.options[0].size}</b><span class="plus${available(p)?'':' more'}" aria-hidden="true">${available(p)?'+':'›'}</span></span></button>`).join('')||'<div class="empty">没有符合条件的咖啡<br><button class="link" id="reset">清除筛选</button></div>'
}
$('#filters').onclick=e=>{if(e.target.matches('button')){category=e.target.textContent;list()}}
$('#q').oninput=$('#available').onchange=$('#sort').onchange=list
$('#grid').onclick=e=>{
 if(e.target.id==='reset'){category='全部';$('#q').value='';$('#available').checked=false;list();return}
 const c=e.target.closest('.card');if(c)detail(items[c.dataset.id])
}
function show(title,body){
 $('#title').textContent=title;panel.innerHTML=body
 if(!dlg.open)dlg.showModal()
 dlg.scrollTop=0
}
$('#close').onclick=()=>dlg.close()
function detail(p,sku){
 let j=sku?p.options.findIndex(v=>v.key===sku):Math.max(0,p.options.findIndex(v=>v.ok))
 show(p.name,picture(p,'detail')+brand(p)+`<p class="notes">${p.notes}</p><div>${p.options.map((v,k)=>`<button class="option" aria-pressed="${j===k}" ${v.ok?'':'disabled'}>${v.size} · ${money(v.price)}${v.ok?'':' 售罄'}</button>`).join('')}</div><button class="primary" id="add"></button><details><summary>咖啡介绍</summary>${escapeText(p.desc)}</details>`)
 function sync(){
   const v=p.options[j],full=(basket[v.key]||0)>=v.stock
   $('#add').disabled=!v.ok||full
   $('#add').textContent=!v.ok?'已售罄':full?'已达库存上限':'加入购物袋 · '+money(v.price)
   panel.querySelectorAll('.option').forEach((b,k)=>{b.setAttribute('aria-pressed',k===j);b.onclick=()=>{j=k;sync()}})
 }
 sync()
 $('#add').onclick=()=>{const id=p.options[j].key;change(id,(basket[id]||0)+1)}
}
async function api(op,data={}){
 const r=await fetch('/member/'+op,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
 const out=await r.json()
 if(!r.ok)throw out
 return out
}
function update(out){
 state=out;basket=out.bag
 $('#count').textContent=Object.values(basket).reduce((a,b)=>a+b,0)
}
function failure(e){
 if(e.error==='session'||e.error==='register'){
   if(hasTarget&&location.hash!=='#returned')return location.replace('/member/?sku='+targetSku)
   $('#grid').replaceChildren();$('#bag').disabled=true
   $('#status').textContent='请先在微信中登录测试会员'
   show('会员商城','<div class="empty">请先登录并注册测试会员，再从会员中心进入商城。<a href="/member/">前往会员中心 →</a></div>')
   return
 }
 if(e.error==='address'||e.error==='invalid'){
   show('请核对收货地址','<p>地址已更新或格式不正确，请重新选择。</p><button class="primary" id="retry">重新读取地址</button>')
   $('#retry').onclick=()=>openBook(checking)
   return
 }
 const msg=e.error==='expired'?'支付请求已过期或已处理，请先查看模拟订单。':e.error==='stock'?'库存发生变化，请重新确认数量。':e.error==='stale'?'购物袋、优惠券、积分或价格已更新，请重新核对。':'请求未确认，请先查看模拟订单，避免重复下单。'
 show('请重新核对','<p>'+msg+'</p><button id="reload" class="primary">刷新购物袋</button><a href="/member/" class="link">查看模拟订单</a>')

 $('#reload').onclick=()=>{history.replaceState(null,'','shop.html#bag');location.reload()}
}
async function run(fn){
 if(busy)return
 busy=true
 try{await fn()}catch(e){failure(e)}finally{busy=false}
}
function change(id,qty){
 run(async()=>{
  update(await api('change',{rev:state.rev,id,qty}))
  cart()
 })
}
function redemption(r){
 return '<div class="dest"><strong>测试积分 · '+r.level+' '+r.rate/10+' 倍</strong><p>可用 '+Math.max(0,r.balance)+' 分 · 每 100 分抵 A$5</p>'+
 (r.max?'<div class="qty"><button aria-label="减少抵扣" id="minus" '+(!r.used?'disabled':'')+'>−</button>'+r.used+' 分<button aria-label="增加抵扣" id="plus" '+(r.used>=r.max?'disabled':'')+'>+</button><button class="link" id="maximum">全部可抵</button></div>':'')+
 '<div class="line">积分抵扣<b>−'+money(r.discount)+'</b></div><div>本单预计获得 '+r.earned+' 分</div></div>'
}
let offers={}
function couponPicker(q){
 const code=q.coupon?.code||''
 const choices=offers[q.delivery.method]
 return '<div class="dest tickets"><strong>选择优惠券</strong><p>每单限一张，先用券再抵积分。换券后请重新选择积分。</p>'+
 choices.map(c=>`<button class="offer" data-coupon="${c.code}" aria-pressed="${c.code===code}" ${c.reason?'disabled':''}><span>${c.name}<small>${c.rule}</small></span><b>${c.reason||(c.code===code?'✓ ':'')+'−'+money(c.saving)}</b></button>`).join('')+
 (code?'<button class="link" data-coupon="">取消用券</button>':'')+'</div>'
}
function reprice(used,coupon=chosen.coupon?.code||''){
 run(async()=>{
  const method=chosen.delivery.method
  const response=await api('shipping',{...orderData(),used,coupon,method})
  offers=response.offers
  chosen=response.options[0]
  cart(true)
  const focus=coupon?panel.querySelector('.offer[aria-pressed=true]'):panel.querySelector('.tickets')
  focus?.scrollIntoView({block:'center'})
 })
}
function cart(review=false){
 const rows=Object.entries(basket).map(([id,n])=>{
  const p=items.find(p=>p.options.some(v=>v.key===id)),v=p?.options.find(o=>o.key===id)
  if(!v)return '<button data-id="'+id+'" data-d="-99">移除已下架商品</button>'
  return `<div class="line row"><img src="https://faducci-cn-preview.onrender.com/images/${p.i}.webp" alt=""><div><strong>${p.name}</strong><p>${p.type} · ${v.size} × ${n}</p><b>${money(n*v.price)}</b>${review?'':`<div class="qty"><button data-id="${id}" data-d="-1" aria-label="减少数量">−</button>${n}<button data-id="${id}" data-d="1" aria-label="增加数量" ${n>=v.stock?'disabled':''}>+</button><button class="link" data-id="${id}" data-d="-99">移除</button></div>${n>v.stock?'库存不足，请调整或移除':''}`}</div></div>`
 }).join('')
 const q=review?chosen:state.quote
 const totals=q&&rows?`<div class="line">商品小计<b>${money(q.subtotal)}</b></div>${review?`<div class="line">${q.delivery.label} · ${q.delivery.weight} g<b>${q.coupon?.code==="post"?money(q.coupon.saving):q.fee?money(q.fee):"免运费"}</b></div>${couponPicker(q)}${q.coupon?`<div class="line">${q.coupon.name}<b>−${money(q.coupon.saving)}</b></div>`:""}${redemption(q.reward)}<div class="line sum">合计<b>${money(q.total)}</b></div>`:'<p>选择收货地址后计算模拟运费</p>'}<button class="primary" id="next">${review?'微信支付（模拟）':'模拟结账'}</button>`:''
 show(review?'③ 核对模拟订单':'会员购物袋','<p>已关联 '+state.number+' · 不扣款、不发货</p>'+(review?'<div class="dest">'+summary(selected)+'</div>':'')+(rows||'<p class="empty">购物袋还是空的</p>')+totals+'<button class="link" id="continue">'+(review?'返回配送方式':'继续选购')+'</button>')
 panel.querySelectorAll('[data-d]').forEach(b=>b.onclick=()=>change(b.dataset.id,Math.max(0,basket[b.dataset.id]+Number(b.dataset.d))))
 $('#continue').onclick=()=>{if(review)return shipping();dlg.close();$('#beans').scrollIntoView()}
 panel.querySelectorAll('[data-coupon]').forEach(b=>b.onclick=()=>reprice(0,b.dataset.coupon))
 if(review&&q.reward.max){
  $('#minus').onclick=()=>reprice(q.reward.used-100)
  $('#plus').onclick=()=>reprice(q.reward.used+100)
  $('#maximum').onclick=()=>reprice(q.reward.max)
 }
 if(totals)$('#next').onclick=()=>{
  if(!review)return openBook(true)
  openCashier(q)
 }
}
const pendingKey=()=> 'wx-sim:'+state.number
function rememberPayment(ref){
 try{if(ref)localStorage.setItem(pendingKey(),ref);else localStorage.removeItem(pendingKey())}catch{}
}
function interrupted(ref){
 show('模拟支付结果待确认','<p>请先查询这笔模拟支付，避免重复提交。查询不会发起扣款。</p><button class="primary" id="lookup">查询模拟支付结果</button><a href="/member/" class="link">查看我的模拟订单 →</a>')
 $('#lookup').onclick=()=>run(()=>lookupPayment(ref))
}
async function lookupPayment(ref){
 let result
 try{result=await api('payment-status',{reference:ref})}
 catch(e){if(e.error==='session')throw e;interrupted(ref);return}
 const found=['paid','refunded'].includes(result.status)
 if(found){
  const fresh=await api('bag')
  items=fresh.items;update(fresh);list()
  rememberPayment(null)
 }
 const title={paid:'已查到模拟支付成功',refunded:'已查到模拟退款',pending:'模拟支付尚未完成',unconfirmed:'未查到已支付订单'}[result.status]
 show(title,(found?'<div class="counter"><strong>模拟订单金额</strong><b>'+money(result.amount)+'</b><p>'+result.id+'</p></div><p>查询未重复下单，未实际扣款。</p>':'<p>暂未确认支付成功，请再次查询或查看订单记录。</p><button class="primary" id="lookup">再次查询</button><button class="link" id="dismiss">返回购物袋</button>')+'<a href="/member/" class="link">查看我的模拟订单 →</a>')
 if(!found){
  $('#lookup').onclick=()=>run(()=>lookupPayment(ref))
  $('#dismiss').onclick=()=>{rememberPayment(null);location.replace('shop.html#bag');location.reload()}
 }
}
function openCashier(q){
 run(async()=>{
  const intent=await api('prepare',{...orderData(),method:q.delivery.method,used:q.reward.used,coupon:q.coupon?.code||'',quote:q})
  show('微信支付 · 模拟收银台',`<div class="counter">
   <strong>CAFE FADUCCI</strong><b>${money(intent.amount)}</b>
   <p>仅供测试 · 不会扣款或发货</p></div>
   <div class="line">商品小计<b>${money(q.subtotal)}</b></div>
   <div class="line">原运费<b>${money(q.coupon?.code==='post'?q.coupon.saving:q.fee)}</b></div>
   ${q.coupon?'<div class="line">'+q.coupon.name+'<b>−'+money(q.coupon.saving)+'</b></div>':''}
   ${q.reward.used?'<div class="line">积分抵扣<b>−'+money(q.reward.discount)+'</b></div>':''}
   <p class="hint">支付请求 15 分钟内有效。请选择要测试的结果，无需输入密码。</p>
   <button class="primary" data-result="success">${intent.amount?'模拟支付成功':'确认零元模拟订单'}</button>
   <button class="link" data-result="lost">模拟支付成功后断网，测试查单</button><div class="line"><button class="link" data-result="fail">模拟支付失败</button><button class="link" data-result="cancel">取消模拟支付</button></div>`)
  panel.querySelectorAll('[data-result]').forEach(b=>b.onclick=()=>run(async()=>{
   const lost=b.dataset.result==='lost'
   const outcome=lost?'success':b.dataset.result
   panel.querySelectorAll('button').forEach(btn=>btn.disabled=true)
   let out
   if(outcome==='success')rememberPayment(intent.reference)
   try{out=await api('mock-pay',{token:intent.token,outcome})}
   catch(e){
    if(outcome==='success'&&(!e.error||e.error==='expired'))return interrupted(intent.reference)
    rememberPayment(null);throw e
   }
   if(lost)return interrupted(intent.reference)
   rememberPayment(null)
   if(outcome!=='success'){
    show(outcome==='cancel'?'已取消模拟支付':'模拟支付失败','<p>未扣款，未生成订单。购物袋已保留，积分和优惠券未使用。</p><button class="primary" id="again">重新模拟支付</button><button class="link" id="review">返回核对订单</button>')
    $('#again').onclick=()=>openCashier(q)
    $('#review').onclick=()=>cart(true)
    return
   }
   update(out)
   show('微信模拟支付成功','<div class="counter"><strong>模拟支付金额</strong><b>'+money(out.receipt.total)+'</b><p>未实际扣款，不发货</p></div><p>模拟订单号 '+out.id+'</p><p>模拟流水号 '+out.receipt.payment.reference+'</p><p>获得 '+out.receipt.reward.earned+' 测试积分</p><a href="/member/" class="link">查看我的模拟订单 →</a>')
  }))
 })
}
let book,checking,selected,chosen
const countries={AU:'澳大利亚',CN:'中国内地'}
const summary=a=>'<strong>'+escapeText(a.name)+'　•••• '+a.phone.slice(-4)+'</strong><br>'+escapeText([countries[a.country],a.region,a.city,a.district,a.street,a.zip].filter(Boolean).join(' '))
function openBook(checkout){
 run(async()=>{await loadBook(checkout)})
}
async function loadBook(checkout){
 checking=checkout
 book=await api('addresses',{action:'list'})
 addresses()
}
function addresses(){
 show(checking?'① 选择收货地址':'我的收货地址',
 '<p class="hint">仅保存在测试账户中，请使用虚构资料。列表第一项为默认地址。</p>'+
 book.entries.map((a,i)=>`<section class="dest">${!i?'<small>默认地址</small>':''}${summary(a)}
 <div class="tools"><button data-edit="${i}">编辑</button>${i?'<button data-default="'+i+'">设为默认</button>':''}<button data-delete="${i}">删除</button></div>
 ${checking?'<button class="primary" data-use="'+i+'">配送至此 →</button>':''}</section>`).join('')+
 (book.entries.length<10?'<button id="newAddress" class="primary">＋ 新增收货地址</button>':'<p>最多保存 10 个地址</p>')+
 '<button class="link" id="backBook">'+(checking?'返回购物袋':'返回会员中心')+'</button>')
 $('#backBook').onclick=()=>checking?cart():location.assign('/member/')
 if($('#newAddress'))$('#newAddress').onclick=()=>form()
 panel.querySelectorAll('[data-use]').forEach(b=>b.onclick=()=>{selected=book.entries[b.dataset.use];shipping()})
 panel.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>form(book.entries[b.dataset.edit]))
 panel.querySelectorAll('[data-default]').forEach(b=>b.onclick=()=>modify('default',book.entries[b.dataset.default].id))
 panel.querySelectorAll('[data-delete]').forEach(b=>b.onclick=()=>{
  const a=book.entries[b.dataset.delete]
  show('删除此地址？','<div class="dest">'+summary(a)+'</div><p>删除后无法恢复，已有模拟订单的配送摘要会保留。</p><button class="primary" id="removeAddr">确认删除</button><button class="link" id="cancel">取消</button>')
  $('#cancel').onclick=addresses
  $('#removeAddr').onclick=()=>modify('delete',a.id)
 })
}
function modify(action,id,value,primary){
 run(async()=>{
  book=await api('addresses',{action,id,value,primary,rev:book.rev})
  addresses()
 })
}
function form(a={}){
 const field=(key,label,max,placeholder='',type='text')=>`<label>${label}<input name="${key}" required type="${type}" maxlength="${max}" placeholder="${placeholder}"></label>`
 show(a.id?'编辑收货地址':'新增收货地址',`<form id="addressForm" autocomplete="off">
 <p class="hint">模拟配送，不会寄出包裹。请使用虚构的姓名、电话和地址。</p>
 <label>国家或地区<select name="country"><option value="AU">澳大利亚</option><option value="CN">中国内地</option></select></label>
 ${field('name','收货人',50)}<div id="localFields"></div>
 <label class="check"><input type="checkbox" name="primary">设为默认地址</label>
 <p role="alert" id="warning"></p><button class="primary">保存地址</button><button type="button" id="cancel" class="link">取消</button></form>`)
 const f=$('#addressForm'),el=f.elements
 el.country.value=a.country||'AU'
 el.namedItem('name').value=a.name||''
 el.primary.checked=!book.entries.length||a.id===book.entries[0]?.id;el.primary.disabled=el.primary.checked
 function local(){
  const c=el.country.value,cn=c==='CN'
  $('#localFields').innerHTML=field('phone',cn?'手机号':'联系电话',24,cn?'11 位内地手机号':'04xx xxx xxx 或 +61','tel')+
   '<label>'+(cn?'省 / 自治区 / 直辖市':'州 / 领地')+'<select required name="region"><option value="">请选择</option>'+book.regions[c].map(s=>'<option>'+s+'</option>').join('')+'</select></label>'+
   field('city',cn?'城市':'郊区 / 城镇（Suburb）',60)+(cn?field('district','区 / 县 / 街道',60):'')+
   field('street','详细地址',140,cn?'街道、小区、楼栋及门牌号':'Unit、门牌号及街道')+field('zip','邮政编码',cn?6:4,cn?'6 位数字':'4 位数字')
  el.zip.inputMode='numeric'
  if(c===a.country)for(const k of ['phone','region','city','district','street','zip'])if(el[k])el[k].value=a[k]||''
 }
 local();el.country.onchange=local
 $('#cancel').onclick=addresses
 f.onsubmit=e=>{
  e.preventDefault()
  const v=Object.fromEntries(new FormData(f)),cn=v.country==='CN'
  const warn=msg=>{$('#warning').textContent=msg}
  if(Object.values(v).some(s=>!s.trim()))return warn('请填完整所有必填项。')
  if(!(cn?/^(?:\+?86)?1[3-9]\d{9}$/:/^(?:\+?61|0)[23478]\d{8}$/).test(v.phone.replace(/[\s()-]/g,'')))return warn(cn?'请输入 11 位内地手机号，可带 +86。':'请输入以 02、03、04、07、08 或 +61 开头的澳洲号码。')
  if(!(cn?/^\d{6}$/:/^\d{4}$/).test(v.zip))return warn(cn?'请输入 6 位邮编。':'请输入 4 位邮编。')
  modify('save',a.id,v,el.primary.checked)
 }
}
const orderData=()=>({rev:state.rev,address:selected.id,bookRev:book.rev})
function shipping(){
 run(async()=>{
  const response=await api('shipping',orderData())
  offers=response.offers
  const {options}=response
  show('② 选择配送方式','<div class="dest">'+summary(selected)+'</div><p>净重 '+options[0].delivery.weight+' g · 模拟运费（澳元）</p>'+
   options.map((q,i)=>`<button class="route" data-route="${i}"><span class="line">${q.delivery.label}<b>${q.fee?money(q.fee):'免运费'}</b></span><span>${q.delivery.rule}</span><strong>合计 ${money(q.total)} →</strong></button>`).join('')+
   '<p class="hint">仅用于测试，不收款、不发货。'+(selected.country==='CN'?'续重不足 500 g 按 500 g 计算。':'')+'</p><button id="backAddr" class="link">更换地址</button>')
  $('#backAddr').onclick=addresses
  panel.querySelectorAll('[data-route]').forEach(b=>b.onclick=()=>{chosen=options[b.dataset.route];cart(true)})
 })
}


$('#bag').onclick=()=>cart()
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
run(async()=>{
 const out=await api('bag')
 items=out.items;update(out);list()
 $('#status').textContent='会员 '+out.number+' · '+(out.source==='refresh'?'价格和库存更新于 ':'使用商品快照 ')+new Date(out.updated).toLocaleString('zh-CN')+' · 仅模拟下单'
 $('#bag').disabled=false
 let ref
 try{ref=localStorage.getItem(pendingKey())}catch{}
 if(ref&&/^WX-SIM-[A-F0-9-]{23}$/.test(ref))return lookupPayment(ref)
 if(hasTarget){
  const p=items.find(p=>p.options.some(v=>v.key===targetSku))
  history.replaceState(null,'',location.pathname+location.search)
  if(!p)return show('商品已下架','<p>请关闭此窗口查看其他咖啡。</p>')
  return detail(p,targetSku)
 }
 if(location.hash==='#bag')cart()
 if(location.hash==='#addresses')await loadBook(false)
})
