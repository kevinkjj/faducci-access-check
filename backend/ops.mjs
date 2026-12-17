import {randomUUID} from 'node:crypto';
import {account} from './rewards.mjs';
import {catalog} from './coupons.mjs';

export function operator(row,snapshot,allowed=process.env.TEST_OPERATOR_NUMBER){
 return !!(allowed&&row?.number===allowed&&row.shop&&row.shop===snapshot?.shop&&snapshot.number===allowed);
}
export async function opsTables(db){
 await db("CREATE TABLE IF NOT EXISTS test_ops_notes(wx text PRIMARY KEY REFERENCES test_members(wx),tag text NOT NULL,note text NOT NULL)");
 await db("CREATE TABLE IF NOT EXISTS test_ops_coupons(code text PRIMARY KEY,enabled boolean NOT NULL DEFAULT true)");
 for(const c of catalog)await db('INSERT INTO test_ops_coupons(code) VALUES($1) ON CONFLICT DO NOTHING',[c.code]);
}
export async function disabled(db){
 return (await db('SELECT code FROM test_ops_coupons WHERE NOT enabled')).map(c=>c.code);
}
const stages=['待发货','已发货','运输中','派送中','已签收'];
export async function manage(db,body,send){
 const {action,id,step,carrier,tracking,number,note,tag,code,enabled}=body||{};
 const bad=()=>send(400,{error:'invalid'});
 const done=rows=>rows.length?send(200,{ok:true}):send(409,{error:'stale'});
 if(action==='list'){
  const people=await db(`SELECT m.number,m.joined,m.shop IS NOT NULL AS linked,n.tag,n.note FROM test_members m
    LEFT JOIN test_ops_notes n USING(wx) ORDER BY m.joined DESC`);
  const orders=await db(`SELECT m.number,o.id,o.created,o.receipt FROM test_mock_orders o JOIN test_members m USING(wx) ORDER BY o.created DESC`);
  const byMember=new Map(people.map(p=>[p.number,[]]));
  for(const o of orders)byMember.get(o.number).push(o);
  const members=people.map(p=>{
   const history=byMember.get(p.number);
   const {balance,level,spend}=account(history);
   return {...p,balance,level:level.name,spend,count:history.length};
  });
  const paused=await disabled(db);
  return send(200,{orders,members,stages,cards:catalog.map(c=>({...c,enabled:!paused.includes(c.code)}))});
 }
 if(action==='note'){
  if(typeof number!=='string'||typeof note!=='string'||note.length>160||!['普通','重点关注','待跟进','已跟进'].includes(tag))return bad();
  return done(await db(`INSERT INTO test_ops_notes(wx,tag,note) SELECT wx,$2,$3 FROM test_members WHERE number=$1
    ON CONFLICT(wx) DO UPDATE SET tag=excluded.tag,note=excluded.note RETURNING tag`,[number,tag,note.trim()]));
 }
 if(action==='coupon'){
  if(!catalog.some(c=>c.code===code)||typeof enabled!=='boolean')return bad();
  return done(await db('UPDATE test_ops_coupons SET enabled=$2 WHERE code=$1 AND enabled<>$2 RETURNING code',[code,enabled]));
 }
 if(action==='advance'){
  if(typeof id!=='string'||!Number.isInteger(step)||step<1||step>=stages.length)return bad();
  let parcel={};
  if(step===1){
   if(!['澳洲邮政','顺丰','DHL','其他'].includes(carrier)||typeof tracking!=='string'||!/^[-A-Za-z0-9]{0,38}$/.test(tracking))return bad();
   parcel={carrier,tracking:tracking||'SIM-'+randomUUID().slice(0,8).toUpperCase()};
  }
  const entry={...parcel,label:stages[step],at:new Date().toISOString()};
  return done(await db(`UPDATE test_mock_orders SET receipt=jsonb_set(receipt,'{events}',
    coalesce(receipt->'events','[]'::jsonb)||jsonb_build_array($2::text::jsonb))
    WHERE id=$1 AND NOT (receipt ? 'refunded') AND jsonb_array_length(coalesce(receipt->'events','[]'::jsonb))=$3 RETURNING id`,
    [id,JSON.stringify(entry),step-1]));
 }
 return bad();
}
