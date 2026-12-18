import {createHash} from 'node:crypto';
import {operator} from './ops.mjs';
import {loadSnapshot} from './snapshot.mjs';
import {audience} from './marketing.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
const preview='/cgi-bin/message/mass/preview';
import {readFileSync} from 'node:fs';
import {catalog} from './commerce.mjs';
import {card,article} from './notice.mjs';
export async function proof(db,appid,env,request=fetch,inventory=catalog){
 const number=env.TEST_OPERATOR_NUMBER;
 const active=()=>Date.now()<Date.parse('2026-12-18T00:55:00Z');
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
   ...(body instanceof FormData?{method:'POST',body}:body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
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
 const data=await inventory();
 const coffee=data.items.find(p=>p.i===0&&p.name==='Raspberry Candy'&&p.type==='奶咖豆');
 const item=coffee&&card(coffee);
 if(!item?.available||item.price!=='200 g · A$24.00'||!item.link.endsWith('b0d74754e2a1df394dc52de7'))return 'catalog mismatch';
 await db('CREATE TABLE IF NOT EXISTS test_preview_once (id text PRIMARY KEY,claimed timestamptz DEFAULT now())');
 const claim=await db("INSERT INTO test_preview_once(id) VALUES ('rc-article-1218-01') ON CONFLICT DO NOTHING RETURNING id");
 if(claim.length!==1)return 'already claimed';
 const upload=async (path,params)=>{
   const form=new FormData();
   form.append('media',new Blob([readFileSync(new URL('rc-proof.jpg',import.meta.url))],{type:'image/jpeg'}),'raspberry.jpg');
   return api(path,form,params);
 };
 const cover=await upload('/cgi-bin/material/add_material',{type:'image'});
 if(!cover.media_id)return 'cover '+code(cover);
 const image=await upload('/cgi-bin/media/uploadimg');
 if(!image.url)return 'image '+code(image);
 const draft=await api('/cgi-bin/draft/add',{articles:[article(item,cover.media_id,image.url)]});
 if(!draft.media_id)return 'draft '+code(draft);
 const saved=await api('/cgi-bin/draft/get',{media_id:draft.media_id});
 const page=saved.news_item?.[0];
 if(saved.news_item?.length!==1||page?.content_source_url!==item.link||!page?.content?.includes('24.00')||!page.content.includes('<img')||!page.thumb_media_id)return 'draft check '+code(saved);
 if(!active()||await owner()!==digest)return 'changed';
 try{
  const result=await api(preview,{touser:openid,msgtype:'mpnews',mpnews:{media_id:draft.media_id}});
  return result.errcode===0?'quota_ok owner_verified accepted':'preview '+code(result);
 }catch{return 'delivery uncertain'}
}
