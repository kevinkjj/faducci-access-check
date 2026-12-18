import {createHash} from 'node:crypto';
import {operator} from './ops.mjs';
import {loadSnapshot} from './snapshot.mjs';
import {audience} from './marketing.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
const preview='/cgi-bin/message/mass/preview';
const content='【CAFE FADUCCI · 新品通知测试】\nONA Coffee｜Raspberry Candy 奶咖豆\n浆果的香甜，搭配奶油白巧克力的柔滑口感。喜欢果香拿铁的你，可以试试这一款。\n\n仅供本人预览，非正式上架公告。';
export async function proof(db,appid,env,request=fetch){
 const number=env.TEST_OPERATOR_NUMBER;
 const active=()=>Date.now()<Date.parse('2026-12-18T00:32:00Z');
 if(!db||!active()||env.RENDER_SERVICE_NAME!=='faducci-wx-openid'||hash(number||'')!=='a85839d1ffd409f7ca676367bced44278a57067f0fcc5a71fbf5992d2e629b88')return 'guard';
 const snapshot=loadSnapshot(env.MEMBER_READONLY_SNAPSHOT);
 const owner=async()=>{
  const [row]=await db('SELECT number,shop,wx,following,checked,prefs FROM test_members JOIN test_marketing USING(wx) WHERE number=$1',[number]);
  if(operator(row,snapshot,number)&&audience([row],{tags:['milk','fruit','chocolate']},'new').eligible===1)return row.wx;
 };
 const digest=await owner();
 if(!digest)return 'ineligible';
 let token;
 const api=async(path,body,extra={})=>{
  const url=new URL('https://api.weixin.qq.com'+path);
  if(token)url.searchParams.set('access_token',token);
  for(const [k,v] of Object.entries(extra))url.searchParams.set(k,v);
  const response=await request(url.href,{signal:AbortSignal.timeout(7000),redirect:'error',
   ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  if(!response.ok)throw Error();
  return response.json();
 };
 const code=r=>Number.isInteger(r.errcode)?r.errcode:'unknown';
 const auth=await api('/cgi-bin/stable_token',{appid,secret:env.WECHAT_APP_SECRET.trim(),grant_type:'client_credential',force_refresh:false});
 token=auth.access_token;
 if(!token)return 'token '+code(auth);
 const q=await api('/cgi-bin/openapi/quota/get',{cgi_path:preview});
 if(q.errcode||!(q.quota?.remain>0))return 'quota '+code(q);
 const list=await api('/cgi-bin/user/get');
 if(!Array.isArray(list.data?.openid))return 'list '+code(list);
 const targets=list.data.openid.filter(v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{16,128}$/.test(v)&&hash(appid+'|'+v)===digest);
 if(targets.length!==1)return 'no unique match';
 const [openid]=targets;
 const u=await api('/cgi-bin/user/info',null,{openid,lang:'zh_CN'});
 if(u.errcode||u.openid!==openid||u.subscribe!==1)return 'follow '+code(u);
 if(!active()||await owner()!==digest)return 'changed';
 await db('CREATE TABLE IF NOT EXISTS test_preview_once (id text PRIMARY KEY,claimed timestamptz DEFAULT now())');
 const claim=await db("INSERT INTO test_preview_once(id) VALUES ('rc-proof-1218-01') ON CONFLICT DO NOTHING RETURNING id");
 if(claim.length!==1)return 'already claimed';
 try{
  const result=await api(preview,{touser:openid,msgtype:'text',text:{content}});
  return result.errcode===0?'quota_ok owner_verified accepted':'preview '+code(result);
 }catch{return 'delivery uncertain'}
}
