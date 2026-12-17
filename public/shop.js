const $=s=>document.querySelector(s), dlg=$('dialog'),panel=$('#panel')
const money=n=>'A$'+(n/100).toFixed(2)
const escapeText=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const available=p=>p.options.some(v=>v.ok)
const min=p=>Math.min(...p.options.map(v=>v.price))
const picture=(p,css='')=>`<div class="picture ${css}"><img loading="lazy" src="images/${p.i}.webp" alt="${p.name}">${available(p)?'':'<small>已售罄</small>'}</div>`
const brand=p=>`<div class="brand">${p.brand} · ${p.type}</div>`
let category='全部',basket={},storage=true
const key='faducci-demo-20261217'
try{
 const saved=JSON.parse(localStorage.getItem(key)||'{}')
 for(const [k,n] of Object.entries(saved)){
   const [i,j]=k.split('-')
   if(/^\d+-\d+$/.test(k)&&items[i]?.options[j]?.ok&&Number.isInteger(n)&&n>0&&n<=99)basket[k]=n
 }
}catch{storage=false}
function count(){
 $('#count').textContent=Object.values(basket).reduce((a,b)=>a+b,0)
 try{localStorage.setItem(key,JSON.stringify(basket))}catch{storage=false}
}
count()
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
function detail(p){
 let j=Math.max(0,p.options.findIndex(v=>v.ok))
 show(p.name,picture(p,'detail')+brand(p)+`<p class="notes">${p.notes}</p><div>${p.options.map((v,k)=>`<button class="option" aria-pressed="${j===k}" ${v.ok?'':'disabled'}>${v.size} · ${money(v.price)}${v.ok?'':' 售罄'}</button>`).join('')}</div><button class="primary" id="add"></button><details><summary>咖啡介绍</summary>${escapeText(p.desc)}</details>`)
 function sync(){
   const v=p.options[j],full=basket[p.i+'-'+j]>=99
   $('#add').disabled=!v.ok||full
   $('#add').textContent=!v.ok?'已售罄':full?'已达数量上限':'加入购物袋 · '+money(v.price)
   panel.querySelectorAll('.option').forEach((b,k)=>{b.setAttribute('aria-pressed',k===j);b.onclick=()=>{j=k;sync()}})
 }
 sync()
 $('#add').onclick=()=>{let id=p.i+'-'+j;basket[id]=(basket[id]||0)+1;count();cart()}
}
function cart(review=false){
 let sum=0
 const rows=Object.entries(basket).map(([id,n])=>{
  const [i,j]=id.split('-'),p=items[i],v=p.options[j];sum+=n*v.price
  return `<div class="line row"><img src="images/${i}.webp" alt=""><div><strong>${p.name}</strong><p>${p.type} · ${v.size} × ${n}</p><b>${money(n*v.price)}</b>${review?'':`<div class="qty"><button data-id="${id}" data-d="-1" aria-label="减少数量">−</button>${n}<button data-id="${id}" data-d="1" aria-label="增加数量" ${n>=99?'disabled':''}>+</button><button class="link" data-id="${id}" data-d="-99">移除</button></div>`}</div></div>`
 }).join('')
 const fee=sum>=6000?0:995
 show(review?'模拟结账':'购物袋',!sum?'<p class="empty">购物袋还是空的</p><button class="primary" id="continue">去选咖啡</button>':`<p>游客体验 · 不记入会员订单。<a class="member" href="https://faducci-wx-openid.onrender.com/member/shop.html">前往会员商城重新选购 →</a>${storage?'':'当前设备无法保存购物袋。'}</p>${rows}<div class="line">商品小计<b>${money(sum)}</b></div><div class="line">澳洲境内模拟配送<b>${fee?money(fee):'免运费'}</b></div><div class="line sum">合计<b>${money(sum+fee)}</b></div><button class="primary" id="next">${review?'完成模拟下单':'模拟结账'}</button><button class="link" id="continue">${review?'返回购物袋':'继续选购'}</button>`)
 panel.querySelectorAll('[data-d]').forEach(b=>b.onclick=()=>{
   const pos=dlg.scrollTop,id=b.dataset.id;basket[id]+=Number(b.dataset.d)
   if(basket[id]<=0)delete basket[id]
   count();cart();dlg.scrollTop=pos
 })
 $('#continue').onclick=()=>{if(review)return cart();dlg.close();$('#beans').scrollIntoView()}
 if(sum)$('#next').onclick=()=>{
   if(!review)return cart(true)
   basket={};count();show('模拟下单完成','<p>本次体验没有扣款，也没有生成真实订单。购物袋已清空。</p><button class="primary" id="done">返回商城</button>');$('#done').onclick=()=>dlg.close()
 }
}
$('#bag').onclick=()=>cart()
list()
