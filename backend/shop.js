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
 $('#grid').innerHTML=data.map(p=>`<button class="card" data-id="${p.i}">${picture(p)}${brand(p)}<strong>${p.name}</strong><span class="notes">${p.notes}</span><span class="line"><b>${money(min(p))}${p.options.length>1?' 起':' · '+p.options[0].size}</b><span class="plus">${available(p)?'+':'›'}</span></span></button>`).join('')||'<div class="empty">没有符合条件的咖啡<br><button class="link" id="reset">清除筛选</button></div>'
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
function detail(p){
 let j=Math.max(0,p.options.findIndex(v=>v.ok))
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
   $('#grid').replaceChildren();$('#bag').disabled=true
   $('#status').textContent='请先在微信中登录测试会员'
   show('会员商城','<div class="empty">请先登录并注册测试会员，再从会员中心进入商城。<a href="/member/">前往会员中心 →</a></div>')
   return
 }
 const msg=e.error==='stock'?'库存发生变化，请重新确认数量。':e.error==='stale'?'购物袋或价格已更新，请重新核对。':'请求未确认，请先查看模拟订单，避免重复下单。'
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
function cart(review=false){
 const rows=Object.entries(basket).map(([id,n])=>{
  const p=items.find(p=>p.options.some(v=>v.key===id)),v=p?.options.find(o=>o.key===id)
  if(!v)return '<button data-id="'+id+'" data-d="-99">移除已下架商品</button>'
  return `<div class="line row"><img src="https://faducci-cn-preview.onrender.com/images/${p.i}.webp" alt=""><div><strong>${p.name}</strong><p>${p.type} · ${v.size} × ${n}</p><b>${money(n*v.price)}</b>${review?'':`<div class="qty"><button data-id="${id}" data-d="-1" aria-label="减少数量">−</button>${n}<button data-id="${id}" data-d="1" aria-label="增加数量" ${n>=v.stock?'disabled':''}>+</button><button class="link" data-id="${id}" data-d="-99">移除</button></div>${n>v.stock?'库存不足，请调整或移除':''}`}</div></div>`
 }).join('')
 const q=state.quote
 const totals=q&&rows?`<div class="line">商品小计<b>${money(q.subtotal)}</b></div><div class="line">澳洲境内模拟配送<b>${q.fee?money(q.fee):'免运费'}</b></div><div class="line sum">合计<b>${money(q.total)}</b></div><button class="primary" id="next">${review?'确认提交模拟订单':'模拟结账'}</button>`:''
 show(review?'核对模拟订单':'会员购物袋','<p>已关联 '+state.number+' · 不扣款、不发货</p>'+(rows||'<p class="empty">购物袋还是空的</p>')+totals+'<button class="link" id="continue">'+(review?'返回购物袋':'继续选购')+'</button>')
 panel.querySelectorAll('[data-d]').forEach(b=>b.onclick=()=>change(b.dataset.id,Math.max(0,basket[b.dataset.id]+Number(b.dataset.d))))
 $('#continue').onclick=()=>{if(review)return cart();dlg.close();$('#beans').scrollIntoView()}
 if(totals)$('#next').onclick=()=>{
  if(!review)return cart(true)
  run(async()=>{
   $('#next').disabled=true
   const out=await api('checkout',{rev:state.rev,quote:q})
   update(out)
   show('模拟下单成功','<p>'+out.id+'</p><p>合计 '+money(out.receipt.total)+' · 未扣款，不发货。</p><a href="/member/" class="link">查看我的模拟订单 →</a>')
  })
 }
}
$('#bag').onclick=()=>cart()
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
run(async()=>{
 const out=await api('bag')
 items=out.items;update(out);list()
 $('#status').textContent='会员 '+out.number+' · '+(out.source==='refresh'?'价格和库存更新于 ':'使用商品快照 ')+new Date(out.updated).toLocaleString('zh-CN')+' · 仅模拟下单'
 $('#bag').disabled=false
 if(location.hash==='#bag')cart()
})
