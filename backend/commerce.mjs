import {opsTables,disabled} from './ops.mjs';
import {paymentTable,prepare,resolvePayment,reference,lookup} from './mock-pay.mjs';
import {coupons,offersFor,price} from './coupons.mjs';
import {account,historyFor} from './rewards.mjs';
import {addressBook,editBook,delivery} from './shipping.mjs';
import {isDeepStrictEqual} from 'node:util';
import {readFileSync} from 'node:fs';
import {randomUUID,createHash} from 'node:crypto';
const base=JSON.parse(readFileSync(new URL('./catalog.json',import.meta.url)));
const key=id=>createHash('sha256').update(id).digest('hex').slice(0,24);
const validPrice=n=>Number.isSafeInteger(n)&&n>0&&n<10000000;
const snapshotStock=JSON.parse(process.env.MEMBER_STOCK_SNAPSHOT||'{}');
for(const item of base.items)for(const v of item.options){
  const n=snapshotStock[v.key];
  if(Number.isSafeInteger(n)&&n>=0){v.stock=Math.min(n,99);v.ok=n>0}
}
let current=base, until=0, pending;
export function synced(products){
  if(!Array.isArray(products)||!products.length)throw Error('empty');
  const byKey=new Map();
  for(const p of products)for(const v of p.variants){
    if(!validPrice(v.priceCents))throw Error('price');
    byKey.set(key(v.id),v);
  }
  let hits=0;
  const items=base.items.map(p=>({...p,options:p.options.map(option=>{
    const v=byKey.get(option.key);
    if(!v)return {...option,stock:0,ok:false};
    hits++;
    const stock=Number.isSafeInteger(v.stock)&&v.stock>0?Math.min(v.stock,99):0;
    return {...option,price:v.priceCents,stock,ok:stock>0};
  })}));
  if(!hits)throw Error('catalog mismatch');
  return {items,updated:new Date().toISOString(),source:'refresh'};
}
export async function catalog(){
  if(Date.now()<until)return current;
  if(!pending)pending=(async()=>{
    try{
      const r=await fetch('https://faducci.com.au/api/products?locale=zh-Hans&snapshot=1',
        {redirect:'error',signal:AbortSignal.timeout(5000)});
      if(!r.ok)throw Error('catalog');
      current=synced((await r.json()).products);
      until=Date.now()+300000;
    }catch{
      current={...current,source:'snapshot'};until=Date.now()+60000;
    }finally{pending=null}
    return current;
  })();
  return pending;
}
export async function tables(db){
  await paymentTable(db);
  await opsTables(db);
  await db("CREATE TABLE IF NOT EXISTS test_addresses (wx text PRIMARY KEY REFERENCES test_members(wx),rev text NOT NULL,entries jsonb NOT NULL)");
  await db("CREATE TABLE IF NOT EXISTS test_bags (wx text PRIMARY KEY REFERENCES test_members(wx),rev text NOT NULL, bag jsonb NOT NULL DEFAULT '{}'::jsonb)");
  await db("CREATE TABLE IF NOT EXISTS test_mock_orders (id text PRIMARY KEY,wx text NOT NULL REFERENCES test_members(wx),revision text NOT NULL,receipt jsonb NOT NULL,created timestamptz NOT NULL DEFAULT now(),UNIQUE(wx,revision))");
}
export function quote(bag,items){
  const lines=[];
  for(const [id,qty] of Object.entries(bag)){
    const product=items.find(p=>p.options.some(v=>v.key===id));
    const v=product?.options.find(o=>o.key===id);
    if(!v||!Number.isInteger(qty)||qty<1||qty>v.stock)return null;
    lines.push({name:product.name,type:product.type,size:v.size,qty,price:v.price});
  }
  const subtotal=lines.reduce((a,l)=>a+l.qty*l.price,0);
  const fee=0;
  return {lines,subtotal,fee,total:subtotal+fee};
}
export async function commerce(db,wx,path,data,send,inventory=catalog){
  const [m]=await db('SELECT number FROM test_members WHERE wx=$1',[wx]);
  if(!m)return send(403,{error:'register'});
  if(path==='addresses')return editBook(db,wx,data,send);
  if(path==='orders'){
    const orders=await historyFor(db,wx);
    const wallet=account(orders);
    return send(200,{orders:orders.slice(0,30),wallet,coupons:coupons(orders,wallet,await disabled(db))});
  }
  if(path==='refund'){
    if(typeof data?.id!=='string'||!/^SIM-[A-F0-9]{8}-[A-F0-9]{4}$/.test(data.id))return send(400,{error:'id'});
    // Refund and checkout both change the cart revision, invalidating stale quotes.
    const rows=await db(`WITH changed AS (
      UPDATE test_bags SET rev=$3 WHERE wx=$1 AND EXISTS (
        SELECT 1 FROM test_mock_orders WHERE wx=$1 AND id=$2 AND receipt ? 'reward' AND NOT (receipt ? 'refunded')
      ) RETURNING wx
    ) UPDATE test_mock_orders SET receipt=jsonb_set(receipt,'{refunded}',to_jsonb(clock_timestamp()))
      WHERE wx=$1 AND id=$2 AND NOT (receipt ? 'refunded') AND EXISTS (SELECT 1 FROM changed) RETURNING id`,[wx,data.id,randomUUID()]);
    return rows.length?send(200,{refunded:true}):send(409,{error:'stale'});
  }
  if(path==='payment-status')return lookup(db,wx,data,send);
  let payment;
  if(path==='mock-pay'){
    payment=await resolvePayment(db,wx,data);
    if(payment.error)return send(payment.status,{error:payment.error});
    if(!payment.request)return send(200,{outcome:payment.outcome});
    data=payment.request;
  }
  const {items,updated,source}=await inventory();
  async function load(){
    const [row]=await db('SELECT bag,rev FROM test_bags WHERE wx=$1',[wx]);
    return row||{bag:{},rev:'empty'};
  }
  const {bag,rev}=await load();
  const state=(bag,rev)=>({number:m.number,bag,rev,quote:quote(bag,items)});
  if(path==='bag')return send(200,{...state(bag,rev),items,updated,source});
  if(!data||data.rev!==rev)return send(409,{error:'stale'});
  const next=randomUUID();
  if(path==='change'){
    const {id,qty}=data;
    if(!/^[0-9a-f]{24}$/.test(id)||typeof id!=='string'||!Number.isInteger(qty)||qty<0||qty>99)return send(400,{error:'quantity'});
    if(qty){
      const v=items.flatMap(p=>p.options).find(v=>v.key===id);
      if(!v||qty>v.stock)return send(409,{error:'stock'});
      bag[id]=qty;
    }else delete bag[id];
    const updated=rev==='empty'?
      await db('INSERT INTO test_bags(wx,rev,bag) VALUES ($1,$2,$3::text::jsonb) ON CONFLICT DO NOTHING RETURNING rev',[wx,next,JSON.stringify(bag)]):
      await db('UPDATE test_bags SET rev=$2,bag=$3::text::jsonb WHERE wx=$1 AND rev=$4 RETURNING rev',[wx,next,JSON.stringify(bag),rev]);
    if(!updated.length)return send(409,{error:'stale'});
    return send(200,state(bag,next));
  }
  if(path!=='prepare'&&path!=='mock-pay'&&path!=='shipping')return send(404,{error:'path'});
  const q=quote(bag,items);
  if(!q||!q.lines.length)return send(409,{error:'stock'});
  const book=await addressBook(db,wx);
  const address=book.entries.find(a=>a.id===data.address);
  if(!address||data.bookRev!==book.rev)return send(409,{error:'address'});
  const orders=await historyFor(db,wx);
  const wallet=account(orders),cards=coupons(orders,wallet,await disabled(db));
  const offers={};
  const options=delivery(q,address).filter(o=>data.method===undefined||data.method===o.delivery.method).map(option=>{
    const choices=offersFor(cards,option);
    offers[option.delivery.method]=choices;
    return price(option,wallet,choices,data.coupon,data.used);
  });
  if(!options.length)return send(409,{error:'stale'});
  if(options.some(x=>!x))return send(409,{error:'stale'});
  if(path==='shipping')return send(200,{options,offers});
  const receipt=options.find(o=>o.delivery.method===data.method);
  if(!receipt||!isDeepStrictEqual(receipt,data.quote))return send(409,{error:'stale'});
  if(path==='prepare')return prepare(db,wx,data,receipt,send);
  receipt.payment={channel:'wechat-simulation',currency:'AUD',amount:receipt.total,reference:reference(payment.token)};
  const id='SIM-'+randomUUID().slice(0,13).toUpperCase();
  // A concurrent checkout or edit can consume this cart revision only once.
  const rows=await db(`WITH active_card AS (
    SELECT code FROM test_ops_coupons WHERE code=$8 AND enabled FOR SHARE
  ), valid AS (
    SELECT wx FROM test_wx_cashier WHERE wx=$1 AND token=$7 AND expires>clock_timestamp() FOR UPDATE
  ), destination AS (
    SELECT wx FROM test_addresses WHERE wx=$1 AND rev=$6 FOR UPDATE
  ), purchased AS (
    UPDATE test_bags SET bag='{}'::jsonb,rev=$3 WHERE wx=$1 AND rev=$2 AND EXISTS (SELECT 1 FROM destination) AND EXISTS (SELECT 1 FROM valid) AND ($8='' OR EXISTS(SELECT 1 FROM active_card)) RETURNING wx
  ), consumed AS (
    DELETE FROM test_wx_cashier WHERE wx=$1 AND token=$7 AND EXISTS (SELECT 1 FROM purchased) RETURNING wx
  ) INSERT INTO test_mock_orders(id,wx,revision,receipt)
    SELECT $4,wx,$2,$5::text::jsonb FROM consumed RETURNING id`,[wx,rev,next,id,JSON.stringify(receipt),book.rev,payment.token,receipt.coupon?.code||'']);
  if(!rows.length)return send(409,{error:'stale'});
  return send(200,{...state({},next),id,receipt});
}
