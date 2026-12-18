import {marketingTables,marketing,recordFollow} from './marketing.mjs';
import {operator,manage} from './ops.mjs';
import {tables,commerce} from './commerce.mjs';
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
const host='https://faducci-wx-openid.onrender.com';
const digest=value=>createHash('sha256').update(value).digest('hex');
const files=new Map(['index.html','member.js','member.css','shop.html','shop.js','store.css','ops.html','ops.css','ops.js','marketing.html','marketing.js','marketing.css','menu.html','menu.js','menu.css','story.html','visit.html','contact.html'].map(name=>[
  name==='index.html'?'/member/':'/member/'+name,readFileSync(new URL(name,import.meta.url))
]));
export async function connect(){
  const dbUrl=process.env.MEMBER_DATABASE_URL?.trim();
  if (!dbUrl) return null;
  try { if(new URL(dbUrl).hostname!=='dpg-dchn17qvcj2c73cj7hr0-a')return null; }catch{return null}
  const {default:postgres}=await import('postgres');
  const sql=postgres(dbUrl,{max:3,idle_timeout:15,connect_timeout:6,onnotice:()=>{}});
  const db=(text,params=[])=>sql.unsafe(text,params);
  db.marketingCheck=async()=>{
    const {marketingCheck}=await import('./marketing-check.mjs');
    const rollback=new Error('rollback');
    try{
      await sql.begin(async tx=>{
        await tx.unsafe('CREATE TEMP TABLE test_marketing_marker(ok boolean)');
        await tx.unsafe('SET LOCAL search_path TO pg_temp');
        await marketingCheck((q,p=[])=>tx.unsafe(q,p));
        throw rollback;
      });
    }catch(e){
      if(e!==rollback)throw e;
      console.info('marketing_rollback_passed new=1 restock=1 delivered=0');
    }
  };
  db.check=async()=>{
    const {shoppingCheck}=await import('./commerce-check.mjs');
    const {journey}=await import('./journey-check.mjs');
    const rollback=new Error('rollback');
    let info;
    try{
      await sql.begin(async tx=>{
        await tx.unsafe('CREATE TEMP TABLE test_run_marker(ok boolean) ON COMMIT DROP');
        await tx.unsafe('SET LOCAL search_path TO pg_temp');
        const testDb=(text,params=[])=>tx.unsafe(text,params);
        const result=await journey(testDb);
        info=[...result,...await shoppingCheck(testDb)];
        throw rollback;
      });
    }catch(e){
      if(e!==rollback)throw e;
      console.info('journey_passed_rollback',...info);
    }
  };
  return db;
}
import {loadSnapshot,viewMember} from './snapshot.mjs';
export function members(db, invitation=process.env.MEMBER_INVITE,clock=Date.now,raw=process.env.MEMBER_READONLY_SNAPSHOT){
  const snapshot=loadSnapshot(raw,process.env.MEMBER_BENEFITS_READONLY);
  let initialized,cleanup=0;
  async function ready(){
    if(!db) return false;
    initialized??=(async()=>{
      await db('CREATE TABLE IF NOT EXISTS test_members (wx TEXT PRIMARY KEY, number TEXT UNIQUE NOT NULL, joined TIMESTAMPTZ DEFAULT now(), shop TEXT UNIQUE, used TEXT UNIQUE, linked TIMESTAMPTZ)');
      await db('CREATE TABLE IF NOT EXISTS test_sessions (token TEXT PRIMARY KEY,wx TEXT NOT NULL, expires TIMESTAMPTZ NOT NULL)');
      await tables(db);
      await marketingTables(db);
      db.marketingCheck?.().catch(e=>console.error('marketing_check_failed',e.code||e.name));
      if(db.check&&Number(process.env.MEMBER_QA_UNTIL)>Date.now())
        db.check().catch(e=>console.error('shopping_check_failed',e.code||e.name));
      if(snapshot&&db.check){
        const [row]=await db('SELECT number,shop,joined FROM test_members WHERE shop=$1 AND number=$2',[snapshot.shop,snapshot.number]);
        const profile=viewMember(row,snapshot)?.profile;
        console.info(operator(row,snapshot)?'ops_owner_match':'ops_owner_unavailable');
        console.info(profile?'member_snapshot_match':'member_snapshot_unmatched');
        const b=profile?.benefits;
        if(b)console.info('benefits_readonly_match',b.points===null?'points_missing':'points_present',b.tier===null?'tier_missing':'tier_present');
        else console.info('benefits_unavailable');
      }
    })().catch(e=>{initialized=null;throw e});
    await initialized;
    if(clock()>cleanup){await db('DELETE FROM test_sessions WHERE expires<=now()');cleanup=clock()+300000}
    return true;
  }
  const cookie=(res,value,age)=>res.setHeader('Set-Cookie','__Host-fd='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+age);
  const token=req=>digest(req.headers.cookie?.match(/(?:^|; *)__Host-fd=([a-f0-9]{64})(?:;|$)/)?.[1]||'');
  const info=async wx=>{
    const [row]=await db('SELECT number,shop,joined FROM test_members WHERE wx=$1',[wx]);
    return {authenticated:true,member:viewMember(row,snapshot),operator:operator(row,snapshot)};
  };
  const attempts=new Map();
  return {
    async login(req,res,send,appid,openid,follow){
      if(!await ready())return send(503,{error:'db'});
      const wx=digest(appid+'|'+openid);
      if(follow)await recordFollow(db,wx,follow);
      const value=randomBytes(32).toString('hex');
      await db('DELETE FROM test_sessions WHERE token=$1',[token(req)]);
      await db("INSERT INTO test_sessions VALUES ($1,$2,now()+interval '12 hours')",[digest(value),wx]);
      cookie(res,value,43200);
      return send(200,await info(wx));
    },
    async handle(req,res,send){
      res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' https://faducci-cn-preview.onrender.com; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'");
      res.setHeader('Referrer-Policy','no-referrer');
      res.setHeader('Cache-Control','no-store');
      res.setHeader('X-Content-Type-Options','nosniff');
      if(req.method==='GET'&&req.url==='/member/ready'){
        const ok=await ready();
        return send(ok?200:503,{database:!!ok,invite:!!invitation&&Number(invitation.split('.')[2])>clock()});
      }
      const path=req.url.split('?')[0];
      if(req.method==='GET'&&files.has(path)){
        res.setHeader('Content-Type',(req.url.endsWith('.js')?'text/javascript':req.url.endsWith('.css')?'text/css':'text/html')+'; charset=utf-8');
        return res.end(files.get(path));
      }
      if(req.method!=='POST'||req.headers.origin!==host||req.headers['content-type']!=='application/json')return send(403,{error:'origin'});
      if(!await ready())return send(503,{error:'db'});
      const sid=token(req);
      if(req.url==='/member/logout'){
        await db('DELETE FROM test_sessions WHERE token=$1',[sid]);cookie(res,'',0);
        return send(200,{authenticated:false});
      }
      const [session]=await db('SELECT wx FROM test_sessions WHERE token=$1 AND expires>now()',[sid]);
      if(!session)return send(401,{error:'session'});
      const {wx}=session;
      const op=req.url.match(/^\/member\/(bag|change|prepare|mock-pay|payment-status|orders|addresses|shipping|refund|ops|marketing)$/);
      if(op){
        let body='';
        for await(const chunk of req){if(body.length+chunk.length>8192)return send(413,{error:'size'});body+=chunk}
        let data;
        try{data=JSON.parse(body)}catch{return send(400,{error:'format'})}
        if(op[1]==='marketing')return marketing(db,wx,snapshot,data,send);
        if(op[1]==='ops'){
          const [row]=await db('SELECT number,shop FROM test_members WHERE wx=$1',[wx]);
          if(!operator(row,snapshot))return send(403,{error:'denied'});
          if(data?.action==='refund'&&typeof data.id==='string'){
            const [target]=await db('SELECT wx FROM test_mock_orders WHERE id=$1',[data.id]);
            if(!target)return send(409,{error:'stale'});
            return commerce(db,target.wx,'refund',{id:data.id},send);
          }
          return manage(db,data,send);
        }
        return commerce(db,wx,op[1],data,send);
      }
      if(req.url==='/member/register'){
        const number='FD-'+randomBytes(6).toString('hex').toUpperCase();
        await db('INSERT INTO test_members (wx,number) VALUES ($1,$2) ON CONFLICT(wx) DO NOTHING',[wx,number]);
      }else if(req.url==='/member/bind'){
        for(const [key,item] of attempts)if(item.until<=clock())attempts.delete(key);
        const item=attempts.get(wx)||{count:0,until:clock()+600000};
        attempts.set(wx,item);
        if(++item.count>5)return send(429,{error:'limit'});
        let body='';
        for await(const chunk of req){if(body.length+chunk.length>512)return send(400,{error:'invite'});body+=chunk}
        let input;
        try{input=JSON.parse(body)}catch{return send(400,{error:'invite'})}
        const code=String(input?.code||'').replace(/[ -]/g,'').toUpperCase();
        const [hash,shop,expires]=(invitation||'').split('.');
        if(!hash)return send(503,{error:'pending'});
        if(!/^[a-f0-9]{64}$/.test(shop)||!(Number(expires)>clock())||digest(code)!==hash)return send(400,{error:'invite'});
        try{
          const rows=await db('UPDATE test_members SET shop=$1,used=$2,linked=now() WHERE wx=$3 AND shop IS NULL RETURNING number',[shop,hash,wx]);
          if(!rows.length)return send(409,{error:'conflict'});
        }catch(e){if(e.code==='23505')return send(409,{error:'conflict'});throw e}
      }else if(req.url!=='/member/status')return send(404,{error:'path'});
      return send(200,await info(wx));
    }
  };
}
