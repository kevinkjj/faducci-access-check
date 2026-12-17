// Only invoked in a transaction with pg_temp as its sole application schema.
// No external login, payment, delivery, or administrative endpoint is opened.
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import {members} from './member.mjs';
import {server} from './server.mjs';

export async function journey(db){
 assert.ok((await db('SELECT current_schema() AS name'))[0].name.startsWith('pg_temp'));
 const hash=s=>createHash('sha256').update(s).digest('hex');
 const number=process.env.TEST_OPERATOR_NUMBER;
 assert.match(number,/^FD-[A-F0-9]{12}$/);
 const pin=randomUUID().replaceAll('-','').toUpperCase(),shop=hash(randomUUID());
 const snapshot=JSON.stringify({number,shop,joined:'2026-12-01',asOf:'2026-12-18',email:'t***@example.org',locale:'en',orders:0,hasAddress:false,hasName:false,drinks:[],flavours:[]});
 const member=members(db,hash(pin)+'.'+shop+'.'+(Date.now()+120000),Date.now,snapshot);
 const users=new Map();
 const app=server('mock',async url=>{
   const key=new URL(url).searchParams.get('code');
   return Response.json({openid:users.get(key),access_token:'mock'});
 },Date.now,member);
 function client(){
  let cookie='';
  const openid=randomUUID();
  const post=async(path,body={},expected=200)=>{
   const req=Object.assign(Readable.from([JSON.stringify(body)]),{method:'POST',url:'/member/'+path,
    headers:{origin:'https://faducci-wx-openid.onrender.com',cookie,'content-type':'application/json'}});
   let status,value;
   const res={setHeader(k,v){if(k==='Set-Cookie')cookie=v.split(';')[0]},writeHead(s){status=s},end(v){value=JSON.parse(v)}};
   await app.listeners('request')[0](req,res);
   assert.equal(status,expected,path+' '+status);
   return value;
  };
  async function login(){
   const code=randomUUID();users.set(code,openid);
   const {state,proof}=await post('start');
   return post('exchange',{state,proof,code});
  }
  return {post,login};
 }
 const owner=client(),buyer=client(),stranger=client();
 const ops=(data,s)=>owner.post('ops',data,s);
 await ops({action:'list'},401);
 await owner.login();
 const admin=(await owner.post('register')).member;
 // Only the ephemeral, empty schema is allowed to use a fixture card.
 assert.equal((await db('SELECT current_schema() AS name'))[0].name.startsWith('pg_temp'),true);
 await db('UPDATE test_members SET number=$1 WHERE number=$2',[number,admin.number]);
 await ops({action:'list'},403);
 assert.equal((await owner.post('bind',{code:pin})).operator,true);
 await buyer.login();
 const call=buyer.post,card=(await call('register')).member.number;
 await call('ops',{action:'list'},403);
 await stranger.login();await stranger.post('register');
 const outputs=[];
 for(const country of ['AU','CN']){
  const bag=await call('bag');
  const product=bag.items.find(p=>p.name==='Gateway'&&p.options.some(v=>v.ok&&v.size==='200 g'))||bag.items.find(p=>p.options.some(v=>v.ok));
  const v=product.options.find(x=>x.ok&&x.size==='200 g')||product.options.find(x=>x.ok);
  const cart=await call('change',{rev:bag.rev,id:v.key,qty:1});
  const value=country==='AU'?{country,name:'Test',phone:'0400000000',city:'Sample',region:'VIC',zip:'3000',street:'1 Test'}:
    {country,name:'测试',phone:'13800000000',city:'测试市',region:'广东',district:'测试区',zip:'510000',street:'测试路'};
  const book=await call('addresses',{action:'save',value,rev:(await call('addresses',{action:'list'})).rev});
  const input={rev:cart.rev,bookRev:book.rev,address:book.entries.find(a=>a.country===country).id,method:'standard',used:0,coupon:country==='AU'&&v.price>=1500?'welcome':'post'};
  const quote=(await call('shipping',input)).options[0];
  const expectedFee=country==='AU'&&v.price<6000?995:0;
  const expectedDiscount=input.coupon==='welcome'?500:0;
  assert.equal(quote.total,v.price-expectedDiscount+expectedFee);
  assert.equal(quote.fee,expectedFee);
  const intent=await call('prepare',{...input,quote});
  const pay={token:intent.token,outcome:'success'};
  const {id,receipt}=await call('mock-pay',pay);
  await call('mock-pay',pay,409);
  const lookup=await call('payment-status',{reference:intent.reference});
  assert.equal(lookup.id,id);assert.equal(lookup.status,'paid');
  assert.equal(receipt.total,quote.total);assert.equal(lookup.amount,quote.total);
  assert.deepEqual((await call('bag')).bag,{});
  const find=async post=>{
   const result=await post();
   const rows=result.orders.filter(o=>o.id===id);
   assert.equal(rows.length,1);return rows[0];
  };
  const adminRead=()=>find(()=>ops({action:'list'}));
  const buyerRead=()=>find(()=>call('orders'));
  const initial=await adminRead();
  assert.equal(initial.number,card);assert.deepEqual(initial.receipt,receipt);
  assert.equal(initial.receipt.events,undefined);
  let tracking;
  const stages=['已发货','运输中','派送中','已签收'];
  for(let step=1;step<=4;step++){
   const action={action:'advance',id,step,carrier:country==='AU'?'澳洲邮政':'顺丰',tracking:''};
   await call('ops',action,403);
   await ops(action);
   await ops(action,409);
   if(step===2){
    await call('logout');await call('orders',{},401);
    assert.equal((await buyer.login()).member.number,card);
   }
   const a=await adminRead(),b=await buyerRead();
   assert.deepEqual(a.receipt,b.receipt);
   const events=b.receipt.events;
   tracking??=events[0].tracking;
   assert.match(tracking,/^SIM-/);
   assert.equal(events[0].tracking,tracking);
   assert.deepEqual(events.map(e=>e.label),stages.slice(0,step));
   assert.equal(b.receipt.payment.reference,intent.reference);
   assert.equal(b.receipt.total,quote.total);
  }
  assert.equal((await stranger.post('orders')).orders.length,0);
  outputs.push([country,id,tracking,product.name,v.size,quote.subtotal,quote.fee,quote.coupon?.saving||0,quote.total,quote.reward.earned,bag.source].join('|'));
 }
 const dashboard=await ops({action:'list'}),mine=await call('orders');
 assert.equal(mine.orders.length,2);
 assert.equal(dashboard.members.find(m=>m.number===card).balance,mine.wallet.balance);
 return outputs;
}
