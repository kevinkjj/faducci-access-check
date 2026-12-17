import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {catalog,commerce} from './commerce.mjs';

// Invoked only inside a transaction that is rolled back. No real member is queried.
export async function shoppingCheck(db){
 const wx='qa-'+randomUUID(),other='qa-'+randomUUID();
 await db('INSERT INTO test_members(wx,number) VALUES($1,$1),($2,$2)',[wx,other]);
 const source=await catalog();
 const test=structuredClone(source);
 const [first,second]=test.items[0].options;
 first.stock=5;first.price=1900;second.stock=0;
 const call=(path,data={},status=200,user=wx)=>commerce(db,user,path,data,(actual,result)=>{
   assert.equal(actual,status);return result;
 },async()=>test);
 const bag=await call('bag');
 assert.deepEqual(bag.bag,{});
 await call('change',{rev:bag.rev,id:second.key,qty:1},409);
 await call('change',{rev:bag.rev,id:first.key,qty:6},409);
 const single=await call('change',{rev:bag.rev,id:first.key,qty:1});
 assert.equal(single.quote.total,2895);
 assert.deepEqual((await call('bag')).bag,single.bag);
 assert.deepEqual((await call('bag',{},200,other)).bag,{});
 const full=await call('change',{rev:single.rev,id:first.key,qty:4});
 assert.equal(full.quote.total,7600);
 await call('checkout',{rev:full.rev,quote:{...full.quote,total:0}},409);
 const payload={rev:full.rev,quote:full.quote};
 const order=await call('checkout',payload);
 await call('checkout',payload,409);
 assert.deepEqual((await call('bag')).bag,{});
 const {orders}=await call('orders');
 assert.equal(orders.length,1);
 assert.equal(orders[0].id,order.id);
 assert.deepEqual(orders[0].receipt,full.quote);
 assert.equal((await call('orders',{},200,other)).orders.length,0);
 return [source.source,source.items.length,source.items.flatMap(p=>p.options).length,source.items.filter(p=>p.options.some(v=>v.ok)).length];
}
