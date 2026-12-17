import assert from 'node:assert/strict';
import {marketing,marketingTables,recordFollow,followReader} from './marketing.mjs';
export async function marketingCheck(db){
 await db('CREATE TEMP TABLE test_members(wx text PRIMARY KEY,number text,shop text)');
 await marketingTables(db);
 const ids=['owner','other','off','stale','absent','unknown'];
 for(const id of ids)await db('INSERT INTO test_members VALUES($1,$2,$3)',[id,id,id]);
 const snapshot={number:'owner',shop:'owner',profile:{drinks:['milk'],flavours:['fruit']}};
 const source=async()=>({items:['a','b'].map(key=>({name:key,type:'奶咖豆',notes:'浆果',options:[{key,stock:1,ok:true}]}))});
 const call=(id,action,data={},expected=200)=>marketing(db,id,snapshot,{action,...data},(status,value)=>{assert.equal(status,expected);return value},source,'owner');
 await call('other','dashboard',{},403);
 await call('other','simulate',{},403);
 const initial=await call('owner','get');
 assert.equal(initial.prefs.news,false);assert.deepEqual(initial.prefs.tags,['milk','fruit']);
 for(const id of ids){
  const mock=followReader(async url=>{
   const path=new URL(url).pathname;
   if(path==='/cgi-bin/stable_token')return Response.json({access_token:'mock',expires_in:7200});
   assert.equal(path,'/cgi-bin/user/info');
   return Response.json(id==='unknown'?{errcode:40164}:{openid:id,subscribe:id==='absent'?0:1});
  });
  const state=await mock('mock','mock',id);
  assert.equal(state,id==='unknown'?'unknown':id==='absent'?'no':'yes');
  await recordFollow(db,id,state);
  if(id!=='off')await call(id,'save',{news:true,tags:[id==='other'?'nut':'fruit'],watch:[id==='other'?'b':'a']});
 }
 await db("UPDATE test_marketing SET checked=now()-interval '25 hours' WHERE wx='stale'");
 const input={kind:'new',id:'a'};
 const {summary,rev}=await call('owner','preview',input);
 assert.deepEqual(summary.counts,{total:6,eligible:1,mismatch:1,unverified:3,off:1});
 for(const duplicate of [false,true]){
  const result=await call('owner','simulate',{...input,rev});
  assert.equal(result.duplicate,duplicate);assert.equal(result.summary.delivered,0);
 }
 const restock={kind:'restock',id:'b'};
 const second=await call('owner','preview',restock);
 assert.equal(second.summary.counts.eligible,1);
 assert.equal((await call('owner','simulate',{...restock,rev:second.rev})).summary.delivered,0);
 await call('owner','save',{news:false,tags:[],watch:[]});
 await call('owner','simulate',{...input,rev},409);
 assert.equal((await call('owner','preview',input)).summary.counts.eligible,0);
 assert.equal((await call('owner','dashboard')).history.length,2);
 await call('owner','save',{news:true,tags:['bad'],watch:[]},400);
}
