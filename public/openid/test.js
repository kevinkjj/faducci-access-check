'use strict';
const query = new URLSearchParams(location.search);
if (location.search || location.hash) history.replaceState(null,'',location.pathname);
const button = document.querySelector('button');
const key = 'faducci.openid.v1';
const inside = /MicroMessenger/i.test(navigator.userAgent);
const show = (title,message,retry=false) => {
  document.querySelector('h1').textContent = title;
  document.querySelector('p').textContent = message;
  button.hidden = !(inside && retry);
  button.disabled = false;
};
async function post(path,body) {
  const control = new AbortController();
  const timer = setTimeout(()=>control.abort(),90000);
  try {
    const response = await fetch('https://faducci-wx-openid.onrender.com/'+path,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
      redirect:'error',credentials:'omit',signal:control.signal,referrerPolicy:'no-referrer'
    });
    const data = await response.json();
    if (!response.ok || data.error) throw data;
    return data;
  } finally {clearTimeout(timer)}
}
function failed(e) {
  const messages = {
    configuration:'后端尚未配置服务号密钥，请等待管理员部署完成。',
    state:'请求已过期或不匹配，请在同一个微信窗口重试。',
    limit:'测试次数较多，请稍等一分钟再试。',
    wechat:'微信未能兑换授权码。'+(Number.isInteger(e?.number)?'错误码 '+e.number:''),
    code:'没有收到有效授权码，请重新开始。'
  };
  show('测试未完成',messages[e?.error] || '连接失败，请检查微信网络或稍后重试。',true);
}
async function run() {
  if (window.self !== window.top || !inside) return;
  button.onclick = async () => {
    show('正在连接测试服务','首次启动可能需要约一分钟，请保持窗口打开。');
    try {
      const {state,proof,url} = await post('start',{});
      if (new URL(url).origin !== 'https://open.weixin.qq.com') throw Error();
      sessionStorage.setItem(key,JSON.stringify({state,proof}));
      location.replace(url);
    } catch(e) {failed(e)}
  };
  if (!query.has('code') && !query.has('state') && !query.has('error')) {
    return show('微信 OpenID 测试','请在五分钟内完成测试。成功后可核对自己的脱敏 OpenID。',true);
  }
  const saved = JSON.parse(sessionStorage.getItem(key)||'null');
  sessionStorage.removeItem(key);
  if (!saved?.proof || query.getAll('state').length!==1 || query.get('state')!==saved.state) throw {error:'state'};
  if (query.has('error') || query.getAll('code').length!==1 || query.get('code')==='authdeny') throw {error:'code'};
  show('正在验证','正在向微信换取 OpenID，请勿刷新。');
  const result = await post('exchange',{...saved,code:query.get('code')});
  if (result.verified!==true || !result.masked) throw Error();
  show('OpenID 获取成功',result.masked+'　已完成微信身份验证，未创建会员账户。');
}
run().catch(failed);
