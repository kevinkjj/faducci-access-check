import {createHash} from 'node:crypto';
import {card} from './notice.mjs';
import {catalog} from './commerce.mjs';
import {viewMember} from './snapshot.mjs';
import {operator} from './ops.mjs';

// Only read the follower flag. No delivery transport or persistent OpenID.
export function followReader(request=fetch){
 let cached, pending;
 return async (appid,secret,openid)=>{
  try{
   if(!secret)return 'unknown';
   const opts={redirect:'error',signal:AbortSignal.timeout(4500)};
   if(!cached||cached.until<Date.now()){
    pending??=(async()=>{
     const r=await request('https://api.weixin.qq.com/cgi-bin/stable_token',{...opts,method:'POST',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({appid,secret,grant_type:'client_credential',force_refresh:false})});
     const t=await r.json();
     if(!r.ok||!t.access_token)throw Error();
     cached={value:t.access_token,until:Date.now()+Math.max(0,t.expires_in-300)*1000};
    })().finally(()=>pending=null);
    await pending;
   }
   const r=await request('https://api.weixin.qq.com/cgi-bin/user/info?'+new URLSearchParams({access_token:cached.value,openid,lang:'zh_CN'}),opts);
   const u=await r.json();
   if(!r.ok||u.errcode||u.openid!==openid){
    if([40001,42001,40014].includes(u.errcode))cached=null;
    return 'unknown';
   }
   return u.subscribe===1?'yes':u.subscribe===0?'no':'unknown';
  }catch{return 'unknown'}
 };
}
export async function marketingTables(db){
 await db('CREATE TABLE IF NOT EXISTS test_marketing(wx text PRIMARY KEY REFERENCES test_members(wx),following text,checked timestamptz,prefs jsonb,edited timestamptz)');
 await db('CREATE TABLE IF NOT EXISTS test_sim_campaigns(id text PRIMARY KEY,created timestamptz DEFAULT now(),summary jsonb NOT NULL)');
}
export async function recordFollow(db,wx,status){
 await db(`INSERT INTO test_marketing(wx,following,checked)
 SELECT wx,$2,now() FROM test_members WHERE wx=$1
 ON CONFLICT(wx) DO UPDATE SET following=excluded.following,checked=excluded.checked`,[wx,status]);
}
const labels={milk:'奶咖',filter:'手冲',black:'黑咖啡',drip:'挂耳',floral:'花香',fruit:'果香',chocolate:'巧克力',fermented:'发酵酒香',nut:'坚果'};
function product(p){
 const tags=({'奶咖豆':['milk'],'手冲豆':['filter','black'],'全能烘焙':['milk','filter','black'],'挂耳咖啡':['drip']})[p.type]||[];
 for(const [key,re] of Object.entries({fruit:/果香|水果|浆果|莓|桃|梨|葡萄|柠檬|樱桃|覆盆子|苹果|菠萝/,floral:/花香|茉莉|木槿/,chocolate:/巧克力|可可/,fermented:/酒|发酵/,nut:/榛子|坚果/}))
  if(re.test(p.notes))tags.push(key);
 return {card:card(p),id:p.options[0].key,name:p.name+' · '+p.type,notes:p.notes,tags,stock:p.options.some(v=>v.ok&&v.stock>0)};
}
export function audience(rows,p,kind,now=Date.now()){
 const counts={total:rows.length,off:0,unverified:0,mismatch:0,eligible:0};
 for(const r of rows){
  const pref=r.prefs;
  if(!pref||(kind==='new'?!pref.news:!pref.watch.includes(p.id)))counts.off++;
  else if(r.following!=='yes'||!(Date.parse(r.checked)>now-86400000))counts.unverified++;
  else if(kind==='new'&&pref.tags.length&&!pref.tags.some(t=>p.tags.includes(t)))counts.mismatch++;
  else counts.eligible++;
 }
 return counts;
}
export async function marketing(db,wx,snapshot,input,send,source=catalog,allowed=process.env.TEST_OPERATOR_NUMBER){
 const [member]=await db('SELECT number,shop FROM test_members WHERE wx=$1',[wx]);
 const action=input?.action;
 if(!member||(!['get','save'].includes(action)&&!operator(member,snapshot,allowed)))return send(403,{error:'denied'});
 const {items,updated,source:origin}=await source();
 const products=items.map(product);
 const bad=()=>send(400,{error:'invalid'});
 if(action==='save'||action==='get'){
  if(action==='save'){
   const {news,watch,tags}=input;
   const valid=(list,keys)=>Array.isArray(list)&&list.length<=keys.length&&new Set(list).size===list.length&&list.every(t=>keys.includes(t));
   if(typeof news!=='boolean'||!valid(watch,products.map(p=>p.id))||!valid(tags,Object.keys(labels)))return bad();
   await db(`INSERT INTO test_marketing(wx,prefs,edited) VALUES($1,$2::text::jsonb,now())
    ON CONFLICT(wx) DO UPDATE SET prefs=excluded.prefs,edited=excluded.edited`,[wx,JSON.stringify({news,watch,tags:news?tags:[]})]);
  }
  const [row]=await db('SELECT following,checked,prefs,edited FROM test_marketing WHERE wx=$1',[wx]);
  const profile=viewMember(member,snapshot).profile;
  return send(200,{products,labels,...row,prefs:row?.prefs??{news:false,watch:[],tags:profile?[...profile.drinks,...profile.flavours]:[]}});
 }
 if(action==='dashboard'){
  const history=await db('SELECT created,summary FROM test_sim_campaigns ORDER BY created DESC LIMIT 20');
  return send(200,{products,labels,history,updated,origin});
 }
 const {kind,id}=input;
 const p=products.find(x=>x.id===id);
 if(!p||!['new','restock'].includes(kind)||!['preview','simulate'].includes(action))return bad();
 const rows=await db('SELECT m.wx,t.prefs,t.following,t.checked FROM test_members m LEFT JOIN test_marketing t USING(wx) ORDER BY m.wx');
 const counts=audience(rows,p,kind);
 const summary={card:p.card,kind,name:p.name,counts,copy:(kind==='new'?'新品上架':'补货到店')+'｜'+p.name+' · '+p.notes,delivered:0};
 const rev=createHash('sha256').update(JSON.stringify([summary,id,rows,p.stock])).digest('hex');
 if(action==='preview')return send(200,{summary,rev});
 if(input.rev!==rev)return send(409,{error:'changed'});
 // One aggregate record per preview, never a queue of individual recipients.
 const saved=await db('INSERT INTO test_sim_campaigns(id,summary) VALUES($1,$2::text::jsonb) ON CONFLICT DO NOTHING RETURNING id',[rev,JSON.stringify(summary)]);
 return send(200,{summary,duplicate:!saved.length});
}
