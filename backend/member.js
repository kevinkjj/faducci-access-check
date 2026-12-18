'use strict';
let orderView=0;
const validSku=v=>typeof v==='string'&&/^[a-f0-9]{24}$/.test(v)
let returnSku=new URLSearchParams(location.search).get('sku')
const destinations=new Map([['shop','shop.html'],['bag','shop.html#bag'],['addresses','shop.html#addresses'],['alerts','marketing.html']]);
const panels=new Map([['orders','#myOrders'],['wallet','#wallet'],['vouchers','#vouchers']]);
const allowed=v=>destinations.has(v)||panels.has(v)||v==='card';
let go=new URLSearchParams(location.search).get('go');
if(!allowed(go))go=null;
const followCheck=location.search==='?follow';
const fragment=location.hash.slice(1);
if(fragment||location.search)history.replaceState(null,'',location.pathname);
const el=s=>document.querySelector(s);
const wx=/MicroMessenger/i.test(navigator.userAgent);
const remember='fd:auto';
const pending='fd:pending';
const message=text=>el('#message').textContent=text;
const errors={invite:'绑定码无效或已过期，请检查后重新输入。',pending:'测试邀请尚未配置。',limit:'尝试次数较多，请稍后再试。',conflict:'账户已经绑定，不能重复绑定或覆盖。',db:'测试库尚未连接，请稍后再试。',session:'登录已过期，请重新登录。',state:'授权过期或窗口不匹配，请重新登录。',wechat:'微信验证未通过，请重新登录。'};
async function api(path,payload={}){
  const res=await fetch('/member/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  const data=await res.json();
  if(!res.ok)throw data;
  return data;
}
function renderProfile(profile){
  const box=el('#profile'),list=el('#profile dl');
  box.hidden=true;
  list.replaceChildren();
  el('#date').textContent='';
  const b=profile?.benefits;
  el('#benefits').hidden=!b;
  el('#points').textContent=b?b.points?.toLocaleString('zh-CN')??'官网未提供':'';
  el('#tier').textContent=b?b.tier??'官网未提供':'';
  el('#checked').textContent=b?'核对日期 '+b.checked+' · 模拟订单不影响积分或等级。':'';
  if(!profile)return;
  const labels={milk:'奶咖',filter:'手冲',black:'黑咖啡',drip:'挂耳',floral:'花香',fruit:'果香',chocolate:'巧克力',fermented:'发酵风味',
    en:'英语','zh-Hans':'简体中文','zh-Hant':'繁體中文',ja:'日语',ko:'韩语'};
  const tags=items=>items.map(key=>labels[key]).join('、')||'未填写';
  el('#date').textContent='同步日期 '+profile.asOf;
  for(const [key,value] of [
    ['会员邮箱',profile.email],['官网注册日',profile.joined+' (UTC)'],
    ['饮用偏好',tags(profile.drinks)],['风味偏好',tags(profile.flavours)],
    ['首选语言',labels[profile.locale]],['称呼',profile.hasName?'已填写':'未填写'],
    ['收货地址',profile.hasAddress?'已保存':'未填写'],['官网关联订单',profile.orders+' 笔']
  ]){
    const term=document.createElement('dt'),detail=document.createElement('dd');
    term.textContent=key; detail.textContent=value; list.append(term,detail);
  }
  box.hidden=false;
}
function display(data){
  if(data.member&&validSku(returnSku))return location.replace('/member/shop.html?sku='+returnSku+'#returned');
  if(data.member&&destinations.has(go))return location.replace('/member/'+destinations.get(go));
  el('#opsLink').hidden=!data.operator;
  renderProfile(data.member?.profile);
  showOrders(data.member);
  const {member,authenticated}=data;
  el('#actions').hidden=false;
  el('#login').hidden=authenticated||!wx;
  el('#register').hidden=!authenticated||!!member;
  el('#logout').hidden=!authenticated;
  el('form').hidden=!member||member.linked;
  el('h1').textContent=member?'我的会员卡':'会员中心';
  el('#number').textContent=member?member.number:authenticated?'微信身份已确认':'尚未登录';
  message(member?(member.linked?'已绑定官网会员 · 测试环境':'微信会员已登录，可在下方绑定官网账户。'):
    authenticated?'注册后，测试库将保存你的微信标识摘要、会员号及注册时间。再次进入可自动登录。':
    wx?'登录后可注册或查看测试会员卡。在此设备再次进入时会自动登录，退出可关闭自动登录。':'请用手机微信打开本页，在微信中登录。');
}
async function login(follow=false){
  message('正在连接微信…');
  const {state,proof,url}=await api('start',{follow});
  if(new URL(url).origin!=='https://open.weixin.qq.com')throw Error();
  sessionStorage.setItem(pending,JSON.stringify({state,proof,follow,returnSku,go}));
  location.replace(url);
}
async function action(fn){
  for(const b of document.querySelectorAll('button'))b.disabled=true;
  try{await fn()}catch(e){
    if(el('#actions').hidden||e.error==='session')display({authenticated:false});
    message(errors[e.error]||'暂时无法完成，请检查网络后重试。');
  }finally{for(const b of document.querySelectorAll('button'))b.disabled=false}
}
el('#login').onclick=()=>action(login);
el('#register').onclick=()=>action(async()=>display(await api('register')));
el('#logout').onclick=()=>action(async()=>{
  localStorage.setItem(remember,'no');
  sessionStorage.removeItem(pending);
  el('#code').value='';
  display(await api('logout'));
});
el('form').onsubmit=e=>{
  e.preventDefault();
  const code=el('#code').value.trim();
  el('#code').value='';
  action(async()=>display(await api('bind',{code})));
};
window.addEventListener('pagehide',()=>{renderProfile(null);showOrders(null)});
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()});
action(async()=>{
  if(fragment){
    const params=new URLSearchParams(fragment);
    const saved=JSON.parse(sessionStorage.getItem(pending)||'null');
    sessionStorage.removeItem(pending);
    if(!saved?.state||params.get('state')!==saved.state||!params.get('code'))throw {error:'state'};
    returnSku=saved.returnSku;
    go=allowed(saved.go)?saved.go:null;
    const data=await api('exchange',{state:saved.state,proof:saved.proof,code:params.get('code')});
    localStorage.setItem(remember,'yes');
    if(saved.follow&&data.member)return location.replace('marketing.html');
    display(data);
    return;
  }
  if(followCheck&&wx)return login(true);
  try{display(await api('status'))}
  catch(e){
    if(e.error!=='session')throw e;
    if(wx&&(localStorage.getItem(remember)==='yes'||((go||validSku(returnSku))&&localStorage.getItem(remember)!=='no')))return login();
    display({authenticated:false});
  }
});

function renderWallet(w){
  const panel=el('#wallet');
  panel.hidden=!w;
  el('#activity').replaceChildren();
  if(!w)return;
  const cash=n=>'A$'+(n/100).toFixed(2);
  el('#rank').textContent=w.level.name+' · '+(w.level.rate/10)+' 倍';
  el('#balance').textContent=Math.max(0,w.balance).toLocaleString('zh-CN');
  el('#spend').textContent=cash(w.spend);
  el('#progress').max=w.next?.threshold||1;
  el('#progress').value=w.next?w.spend:1;
  el('#upgrade').textContent=(w.next?'再消费 '+cash(w.next.threshold-w.spend)+' 升至'+w.next.name:'已达最高等级')+(w.balance<0?' · 待补回 '+(-w.balance)+' 分，后续积分优先冲抵':'');
  el('#activity').textContent=w.history.length?'':'暂无积分记录';
  for(const e of w.history){
    const row=document.createElement('div'),label=document.createElement('b');
    label.textContent=e.refund?'退款 · 扣回 '+e.earned+' 分，返还 '+e.used+' 分':'下单 · 获得 '+e.earned+' 分，抵扣 '+e.used+' 分';
    row.append(label,document.createElement('br'),new Date(e.at).toLocaleString('zh-CN')+' · '+e.id);
    el('#activity').append(row);
  }
}
function refundControl(box,id,r,member){
  const btn=document.createElement('button'),cancel=document.createElement('button'),hint=document.createElement('p');
  btn.textContent='模拟全额退款';
  cancel.textContent='取消';
  cancel.hidden=true;
  cancel.onclick=()=>{cancel.hidden=true;hint.textContent='';btn.textContent='模拟全额退款'};
  btn.onclick=async()=>{
    if(cancel.hidden){
      hint.textContent='将扣回 '+r.earned+' 分，返还 '+r.used+' 分并重新计算等级和用券资格。余额不足时由后续积分补回。仅影响测试记录。';
      cancel.hidden=false;
      btn.textContent='确认模拟退款';
      return;
    }
    btn.disabled=cancel.disabled=true;
    try{
      await api('refund',{id});
      message('模拟退款完成，测试积分和等级已更新。');
      await showOrders(member);
    }catch{
      hint.textContent='请刷新查看退款状态，避免重复操作。';
    }
  };
  box.append(hint,btn,cancel);
}
async function showOrders(member){
  renderWallet(null);
  el('#cards').replaceChildren();el('#vouchers').hidden=true;
  const version=++orderView;
  const target=el('#orders');
  el('#shopping').hidden=!member;
  target.replaceChildren();
  if(!member)return;
  target.textContent='正在读取模拟订单…';
  const money=n=>'A$'+(n/100).toFixed(2);
  try{
    const {orders,wallet,coupons}=await api('orders');
    if(version!==orderView)return;
    renderWallet(wallet);
    for(const c of coupons){
      const card=document.createElement('div');
      const value=document.createElement('b'),desc=document.createElement('div'),title=document.createElement('strong'),state=document.createElement('em');
      value.textContent=c.value;title.textContent=c.name;state.textContent=c.reason||'待使用';
      desc.append(title,document.createElement('br'),c.rule);
      card.className=c.reason?'ticket muted':'ticket';
      card.append(value,desc,state);el('#cards').append(card);
    }
    el('#vouchers').hidden=false;
    target.textContent=orders.length?'':'暂时没有模拟订单';
    for(const {id,created,receipt} of orders){
      const box=document.createElement('details');
      const line=(tag,text)=>{const child=document.createElement(tag);child.textContent=text;box.append(child)};
      line('summary',id+' · '+money(receipt.total)+(receipt.refunded?' · 已退款':''));
      line('p',new Date(created).toLocaleString('zh-CN')+' · 模拟完成');
      for(const v of receipt.lines)line('div',v.name+' · '+v.type+' '+v.size+' × '+v.qty+'　'+money(v.qty*v.price));
      line('p','小计 '+money(receipt.subtotal)+' · 运费 '+money(receipt.fee));
      if(receipt.coupon)line('p',receipt.coupon.name+' · 已减 '+money(receipt.coupon.saving)+(receipt.refunded?' · 已重新核算资格':''));
      if(receipt.payment){
        const pay=receipt.payment;
        line('p','微信模拟支付 · '+money(pay.amount)+' · '+(receipt.refunded?'已模拟退款':'模拟成功'));
        line('p','模拟流水号 '+pay.reference+' · 未实际扣款');
      }
      const d=receipt.delivery;
      if(d)line('p',d.label+' · '+d.weight+' g · '+d.destination);
      const events=receipt.events||[];
      if(!receipt.refunded)line('p','模拟物流 · '+(events.at(-1)?.label||'待发货'));
      if(events.length){
        line('div',events[0].carrier+'（模拟） · '+events[0].tracking);
        for(const e of events)line('p',new Date(e.at).toLocaleString('zh-CN')+' · '+e.label);
      }
      const r=receipt.reward;
      if(r){
        line('p',r.level+' · '+r.rate/10+' 倍 · 获得 '+r.earned+' 分 · 使用 '+r.used+' 分抵扣 '+money(r.discount));
        if(receipt.refunded)line('p','模拟全额退款 · '+new Date(receipt.refunded).toLocaleString('zh-CN')+' · 已冲销积分');
        else refundControl(box,id,r,member);
      }else line('p','历史模拟订单，不参与积分。');
      target.append(box);
    }
    if(panels.has(go)){el(panels.get(go)).scrollIntoView();go=null}
  }catch{if(version===orderView)target.textContent='读取失败，请刷新重试。'}
}
