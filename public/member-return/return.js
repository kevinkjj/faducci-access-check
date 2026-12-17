const params=new URLSearchParams(location.search);
history.replaceState(null,'',location.pathname);
const code=params.get('code'),state=params.get('state');
const valid=!params.has('error')&&params.getAll('state').length===1&&params.getAll('code').length===1&&/^[a-f0-9]{48}$/.test(state)&&/^[\w-]{8,256}$/.test(code)&&code!=='authdeny';
location.replace('https://faducci-wx-openid.onrender.com/member/#'+(valid?new URLSearchParams({code,state}):'denied'));
