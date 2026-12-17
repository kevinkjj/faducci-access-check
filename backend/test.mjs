import {execFileSync} from 'node:child_process';
if(process.env.RENDER==='true' || process.platform!=='win32'){
  execFileSync('npm',['ci','--ignore-scripts','--no-audit','--no-fund'],{cwd:new URL('.',import.meta.url),stdio:'inherit'});
}
import {server} from './server.mjs';
import assert from 'node:assert/strict';
import {once} from 'node:events';
let clock=1, calls=0;
const origin='https://faducci-cn-preview.onrender.com';
for(const secret of ['', 'dummy']){
 const app=server(secret,async url=>{
   calls++;
   const endpoint=new URL(url);
   assert.equal(endpoint.origin,'https://api.weixin.qq.com');
   assert.equal(endpoint.searchParams.get('secret'),secret);
   return Response.json(calls===1?{openid:'abcd1234567890efgh',access_token:'private'}:{errcode:40029,errmsg:'sensitive'});
 },()=>clock);
 app.listen(0,'127.0.0.1');await once(app,'listening');
 const post=async (data,host=origin)=>{
   const r=await fetch('http://127.0.0.1:'+app.address().port+(data?'/exchange':'/start'),{method:'POST',headers:{origin:host,'Content-Type':'application/json'},body:JSON.stringify(data||{})});
   return r.json();
 };
 try{
   assert.equal((await post(null,'https://example.org')).error,'origin');
   const flow=await post();
   if(!secret){assert.equal(flow.error,'configuration');continue}
   const payload={state:flow.state,proof:flow.proof,code:'testcode123'};
   assert.equal((await post({...payload,proof:'wrong'})).error,'state');
   assert.deepEqual(await post(payload),{verified:true,masked:'abcd••••••efgh'});
   assert.equal((await post(payload)).error,'state');
   const next=await post();
   assert.deepEqual(await post({...next,code:payload.code}),{error:'wechat',number:40029});
   const old=await post();clock+=300001;
   assert.equal((await post({...old,code:payload.code})).error,'state');
   assert.equal(calls,2);
 }finally{app.close()}
}
import './snapshot-test.mjs';
