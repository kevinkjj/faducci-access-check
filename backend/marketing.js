'use strict';
const $=s=>document.querySelector(s),app=$('#app'),msg=$('#status'),admin=location.hash==='#admin';
const when=t=>new Date(t).toLocaleString('zh-CN',{timeZone:'Australia/Melbourne',hour12:false});
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
async function api(action,body={}){
 const r=await fetch('/member/marketing',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...body})});
 if(!r.ok)throw Error(({401:'请返回会员中心重新登录。',403:'此页面需要对应的会员或运营权限。',409:'订阅、库存或关注状态已变化，请重新预览。'})[r.status]||'操作失败，请稍后再试。');
 return r.json();
}
function run(fn){
 return async()=>{
  msg.textContent='正在处理…';app.inert=true;
  try{msg.textContent=await fn()||''}catch(e){msg.textContent=e.message}
  finally{app.inert=false}
 };
}
const check=(group,id,text,on)=>'<label><input type="checkbox" name="'+group+'" value="'+esc(id)+'" '+(on?'checked':'')+'>'+esc(text)+'</label>';
const selected=group=>[...app.querySelectorAll('input[name="'+group+'"]:checked')].map(x=>x.value);
function member(d){
 const {prefs,following,checked}=d;
 const state=!checked?'尚未检测':Date.now()-Date.parse(checked)>=86400000?'已过期，请重新检测':
  ({yes:'已关注',no:'未关注',unknown:'微信暂未返回有效结果'})[following];
 app.innerHTML=`<section><h2>服务号 · CAFE FADUCCI</h2><strong>${state}</strong>
 <p>${checked?'上次检测 '+when(checked)+'（墨尔本）<br>':''}仅在微信内主动检测，有效期 24 小时。检测不会自动关注或订阅。</p>
 ${/MicroMessenger/i.test(navigator.userAgent)?'<a href="/member/?follow">重新授权并检测关注 →</a>':'请在微信内打开此页进行检测。'}</section>
 <section><h2>新品提醒</h2>${check('news','yes','订阅新到咖啡豆与挂耳咖啡',prefs.news)}
 <div id="filters"><small>匹配任一偏好即可。留空接收全部新品。首次可参考已绑定的口味资料。</small>
 <div class="tags">${Object.entries(d.labels).map(([k,v])=>check('taste',k,v,prefs.tags.includes(k))).join('')}</div></div></section>
 <section><details><summary>补货提醒 · 已选 <b id="n">${prefs.watch.length}</b> 款</summary>
 <p>按商品订阅，任一规格补货都可匹配，不受新品口味限制。</p>
 ${d.products.map(p=>check('watch',p.id,p.name+(p.stock?'':'（暂缺）'),prefs.watch.includes(p.id))).join('')}</details></section>
 <p>保存后仅在测试库记录偏好，供模拟筛选使用。可随时取消。检测前请先保存修改。</p>
 <button class="primary" id="save">保存订阅设置</button><button id="clear">取消全部订阅</button>`;
 const update=()=>{$('#filters').hidden=!selected('news').length;$('#n').textContent=selected('watch').length};
 app.onchange=update;update();
 $('#save').onclick=run(async()=>{member(await api('save',{news:!!selected('news').length,tags:selected('taste'),watch:selected('watch')}));return '订阅设置已保存。'});
 $('#clear').onclick=run(async()=>{member(await api('save',{news:false,tags:[],watch:[]}));return '已取消全部提醒。'});
}
async function dashboard(){
 $('h1').textContent='微信会员营销';$('#back').href='ops.html';$('#back').textContent='返回运营后台';
 const d=await api('dashboard');
 app.innerHTML=`<section><h2>模拟活动</h2><p>手动模拟上新或补货，不改变真实库存。商品资料来自${d.origin==='refresh'?'只读同步':'测试快照'}。</p>
 <select aria-label="活动类型" id="kind"><option value="new">新品上架 · 按口味</option><option value="restock">商品补货 · 按订阅</option></select>
 <select aria-label="活动商品" id="sku">${d.products.map(p=>'<option value="'+p.id+'">'+esc(p.name)+'</option>').join('')}</select>
 <p id="tags"></p><button id="preview">预览文案与匹配人数</button></section>
 <div id="result"></div><section><h2>模拟记录 · 最近 20 次</h2>
 ${d.history.map(({created,summary:s})=>'<div class="line"><div>'+esc(s.copy)+'<small>'+when(created)+' · 墨尔本时间</small><small>匹配 '+s.counts.eligible+' 人 · 实发 0 条</small></div></div>').join('')||'暂无模拟记录'}</section>`;
 const values=()=>({kind:$('#kind').value,id:$('#sku').value});
 app.onchange=()=>{
  $('#result').replaceChildren();
  const p=d.products.find(p=>p.id===values().id);
  $('#tags').textContent=(p.stock?'有货':'暂无库存')+' · '+(values().kind==='new'?p.tags.map(t=>d.labels[t]).join(' / '):'仅匹配订阅该款的会员');
 };app.onchange();
 $('#preview').onclick=run(async()=>{
  const input=values(),{summary,rev}=await api('preview',input),c=summary.counts,product=summary.card;
  $('#result').innerHTML=`<div class="card"><h2>消息预览</h2>${product?`<blockquote><img width="114" src="${esc(product.image)}" alt="${esc(product.name)}"><h2>${esc(product.name)}</h2>${esc(product.notes)}<p>${esc(product.price)} ${product.available?"":"已售罄"}</p><a href="${esc(product.link)}">查看商品详情 →</a></blockquote>`:esc(summary.copy)}
  ${[['全部测试会员',c.total],['未订阅此项',c.off],['未关注、未核实或已过期',c.unverified],['口味不符',c.mismatch],['可模拟推送',c.eligible]].map(([k,v])=>'<div class="line">'+k+'<b>'+v+' 人</b></div>').join('')}
  <button id="simulate" class="primary">确认模拟 · 实发 0 条</button><small>仅保存汇总。相同受众和内容不会重复记录。</small></div>`;
  $('#simulate').onclick=run(async()=>{
   const r=await api('simulate',{...input,rev});await dashboard();
   return (r.duplicate?'已跳过重复记录':'模拟完成')+' · 匹配 '+r.summary.counts.eligible+' 人，实发 0 条。';
  });
 });
}
window.addEventListener('pagehide',()=>app.replaceChildren());
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
run(admin?dashboard:async()=>member(await api('get')))();
