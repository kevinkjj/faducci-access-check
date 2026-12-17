'use strict';
let orderView=0;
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
async function login(){
  message('正在连接微信…');
  const {state,proof,url}=await api('start');
  if(new URL(url).origin!=='https://open.weixin.qq.com')throw Error();
  sessionStorage.setItem(pending,JSON.stringify({state,proof}));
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
  localStorage.removeItem(remember);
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
    const data=await api('exchange',{...saved,code:params.get('code')});
    localStorage.setItem(remember,'yes');
    display(data);
    return;
  }
  try{display(await api('status'))}
  catch(e){
    if(e.error!=='session')throw e;
    if(wx&&localStorage.getItem(remember)==='yes')return login();
    display({authenticated:false});
  }
});

async function showOrders(member){
  const version=++orderView;
  const target=el('#orders');
  el('#shopping').hidden=!member;
  target.replaceChildren();
  if(!member)return;
  target.textContent='正在读取模拟订单…';
  const money=n=>'A$'+(n/100).toFixed(2);
  try{
    const {orders}=await api('orders');
    if(version!==orderView)return;
    target.textContent=orders.length?'':'暂时没有模拟订单';
    for(const {id,created,receipt} of orders){
      const box=document.createElement('details');
      const line=(tag,text)=>{const child=document.createElement(tag);child.textContent=text;box.append(child)};
      line('summary',id+' · '+money(receipt.total));
      line('p',new Date(created).toLocaleString('zh-CN')+' · 模拟完成');
      for(const v of receipt.lines)line('div',v.name+' · '+v.type+' '+v.size+' × '+v.qty+'　'+money(v.qty*v.price));
      line('p','小计 '+money(receipt.subtotal)+' · 运费 '+money(receipt.fee));
      const d=receipt.delivery;
      if(d)line('p',d.label+' · '+d.weight+' g · '+d.destination);
      target.append(box);
    }
  }catch{if(version===orderView)target.textContent='读取失败，请刷新重试。'}
}
