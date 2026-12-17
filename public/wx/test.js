'use strict';
const query = new URLSearchParams(location.search);
if (location.search || location.hash) history.replaceState(null, '', location.pathname);
const button = document.querySelector('button');
const key = 'faducci.wx.check.v1';
function show(title, detail) {
  document.querySelector('h1').textContent = title;
  document.querySelector('p').textContent = detail;
}
function run() {
  if (window.top !== window.self || location.origin !== 'https://faducci-cn-preview.onrender.com') return;
  const inside = /MicroMessenger/i.test(navigator.userAgent);
  if (query.has('code') || query.has('state') || query.has('error')) {
    const expected = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    button.textContent = '重新测试';
    const [nonce, time] = (expected || '').split('.');
    const age = Date.now() - Number(time);
    if (!nonce || query.getAll('state').length !== 1 || nonce !== query.get('state') || !(age >= 0 && age < 600000)) {
      show('请求未匹配', '请在同一个微信窗口重新开始，并在十分钟内完成。');
    } else if (query.has('error') || query.getAll('code').length !== 1 || !query.get('code')?.trim() || query.get('code') === 'authdeny') {
      show('未收到授权码', '微信未返回授权码，请重新测试。');
    } else {
      show('回调检查通过', '已收到授权码，本次请求匹配。测试到此结束，尚未验证用户身份。');
      return;
    }
  }
  if (!inside) return;
  button.hidden = false;
  button.onclick = () => {
    try {
      const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2,'0')).join('');
      sessionStorage.setItem(key, state + '.' + Date.now());
      const url = new URL('https://open.weixin.qq.com/connect/oauth2/authorize');
      url.search = new URLSearchParams({appid:'wx301627a96a7245c5',redirect_uri:location.origin+'/wx/',response_type:'code',scope:'snsapi_base',state});
      url.hash = 'wechat_redirect';
      location.replace(url.href);
    } catch { unavailable(); }
  };
}
function unavailable() {
  button.hidden = true;
  show('无法使用临时存储', '请重新打开微信窗口后再试。');
}
try { run(); } catch { unavailable(); }
