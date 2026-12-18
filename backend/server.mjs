import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const origin = 'https://faducci-cn-preview.onrender.com';
const appid = 'wx301627a96a7245c5';
const random = () => randomBytes(24).toString('hex');
import {followReader} from './marketing.mjs';
import {connect,members} from './member.mjs';
export function server(secret, request = fetch, now = Date.now, member = members(null)) {
  const readFollow=followReader(request);
  const pending = new Map();
  let reset = 0, starts = 0, exchanges = 0;
  return createServer(async (req,res) => {
    const send = (status,data) => {
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','Vary':'Origin'});
      res.end(JSON.stringify(data));
    };
    try {
      if (req.method === 'GET' && req.url === '/healthz') return send(200,{ok:true});
      const login=['/member/start','/member/exchange'].includes(req.url);
      if (!login && req.url.startsWith('/member/')) return await member.handle(req,res,send);
      const caller=login?'https://faducci-wx-openid.onrender.com':origin;
      if (!login && !['/start','/exchange'].includes(req.url)) return send(404,{error:'path'});
      if (req.headers.origin !== caller) return send(403,{error:'origin'});
      res.setHeader('Access-Control-Allow-Origin',caller);
      res.setHeader('Access-Control-Allow-Headers','Content-Type');
      res.setHeader('Access-Control-Allow-Methods','POST');
      if (req.method === 'OPTIONS') return send(204);
      if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') return send(400,{error:'format'});
      if (!secret) return send(503,{error:'configuration'});
      let body = '';
      for await (const chunk of req) {
        if (body.length + chunk.length > 1024) return send(413,{error:'size'});
        body += chunk;
      }
      let data;
      try { data = JSON.parse(body); } catch { return send(400,{error:'format'}); }
      if (now() >= reset) { starts = exchanges = 0; reset = now()+60000; }
      for (const [key,item] of pending) if (item.until <= now()) pending.delete(key);
      if (req.url.endsWith('/start')) {
        if (++starts > 30) return send(429,{error:'limit'});
        const state = random(), proof = random();
        pending.set(state,{proof,login,follow:login&&data?.follow===true,until:now()+300000});
        const params = new URLSearchParams({appid,redirect_uri:origin+(login?'/member-return/':'/openid/'),response_type:'code',scope:'snsapi_base',state});
        return send(200,{state,proof,url:'https://open.weixin.qq.com/connect/oauth2/authorize?'+params+'#wechat_redirect'});
      }
      const {state,proof,code} = data ?? {};
      const session = pending.get(state);
      if (!session || login!==session.login || proof !== session.proof) return send(403,{error:'state'});
      pending.delete(state);
      if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{8,256}$/.test(code) || code === 'authdeny') return send(400,{error:'code'});
      if (++exchanges > 10) return send(429,{error:'limit'});
      const params = new URLSearchParams({appid,secret,code,grant_type:'authorization_code'});
      const response = await request('https://api.weixin.qq.com/sns/oauth2/access_token?'+params,
        {redirect:'error',signal:AbortSignal.timeout(9000)});
      const result = await response.json();
      if (!response.ok || result.errcode || typeof result.openid !== 'string' ||
          !/^[A-Za-z0-9_-]{16,128}$/.test(result.openid) || !result.access_token)
        return send(502,{error:'wechat',number:Number.isInteger(result.errcode)?result.errcode:null});
      if(login)return await member.login(req,res,send,appid,result.openid,session.follow?await readFollow(appid,secret,result.openid):null);
      return send(200,{verified:true,masked:result.openid.slice(0,4)+'••••••'+result.openid.slice(-4)});
    } catch { if (!res.headersSent) send(502,{error:'network'}); }
  });
}
async function inspect(db){
 const {operator}=await import('./ops.mjs');
 const {loadSnapshot}=await import('./snapshot.mjs');
 const snapshot=loadSnapshot(process.env.MEMBER_READONLY_SNAPSHOT);
 const [row]=await db("SELECT number,shop,following,checked,checked>now()-interval '24 hours' AS fresh,prefs FROM test_members LEFT JOIN test_marketing USING(wx) WHERE number=$1",[process.env.TEST_OPERATOR_NUMBER]);
 if(!operator(row,snapshot))throw Error();
 const out={checked:row.checked,follow:row.following||'unchecked',fresh:row.fresh,news:row.prefs?.news===true};
 if(row.following==='yes'&&row.fresh){
  const {product,audience}=await import('./marketing.mjs');
  const {readFileSync}=await import('node:fs');
  const items=JSON.parse(readFileSync(new URL('./catalog.json',import.meta.url))).items;
  const control={following:'yes',checked:new Date(),prefs:{news:true,tags:['nut']}};
  out.matches=items.filter(p=>p.name==='Raspberry Candy').map(p=>{
    const coffee=product(p);
    return [p.type,audience([row],coffee,'new').eligible,audience([control],coffee,'new').mismatch];
  });
 }
 console.info('rc_follow_review2',JSON.stringify(out));
}
if (import.meta.url === pathToFileURL(process.argv[1]).href){
 const db=await connect();
 if(db)await inspect(db).catch(()=>console.info('rc_follow_review2 unavailable'));
  server(process.env.WECHAT_APP_SECRET?.trim(),fetch,Date.now,members(db)).listen(Number(process.env.PORT || 10000),'0.0.0.0');
}
