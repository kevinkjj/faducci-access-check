import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {shopQuote} from "../server.mjs";
const items=[{variantId:"pack1",quantity:1,priceCents:2400}];
const cart={items,fulfillment:"shipping",requestId:randomUUID()};
const result={items,currency:"AUD",member:false,savedAddress:false,subtotal:2400,shipping:995,total:3395,fulfillment:"shipping"};
test("only SKU, quantity, price, AU fulfillment and language reach the store",async()=>{
  const v=await shopQuote(cart,async(url,init)=>{
    assert.equal(url,"https://faducci.com.au/api/app-checkout/quote");
    assert.deepEqual(init.headers,{"Content-Type":"application/json",Origin:"https://faducci.com.au"});
    assert.equal(init.redirect,"error");
    assert.deepEqual(JSON.parse(init.body),{items,fulfillment:"shipping",locale:"zh-Hans"});
    return Response.json({...result,paymentEnabled:true,receipt:"do-not-forward"});
  });
  assert.deepEqual(v,{status:"preview",currency:"AUD",fulfillment:"shipping",subtotal:2400,shipping:995,total:3395,source:"store",priceCheck:"origin"});
});
test("rejects private fields, changed prices and mismatched results",async()=>{
  for(const data of [{...cart,email:"test@example.invalid"},{...cart,items:[{...items[0],name:"no"}]}])
    await assert.rejects(shopQuote(data,async()=>assert.fail("Unexpected request")),{status:400});
  await assert.rejects(shopQuote(cart,async()=>Response.json({},{status:409})),{status:409});
  for(const fields of [{member:true},{total:1},{items:[{...items[0],variantId:"other"}]}])
    await assert.rejects(shopQuote(cart,async()=>Response.json({...result,...fields})),/Unexpected price/);
});
