import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import {card,article} from './notice.mjs';
const items=JSON.parse(readFileSync(new URL('catalog.json',import.meta.url))).items;
const sample=card(items[0]);
assert.equal(new Set(items.map(p=>card(p).link)).size,items.length);
const a=article(sample,'cover','https://mmbiz.qpic.cn/test');
assert.equal(a.content_source_url,sample.link);
assert.ok(a.content.includes(sample.price));
const cache=new Map();
const store={getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)};
async function load(file,href,authenticated){
 const elements={},location=new URL(href,sample.link);
 let target;
 location.replace=dest=>target=dest;
 const get=k=>elements[k]??={value:'',replaceChildren(){},querySelectorAll:()=>[],showModal(){this.open=true}};
 const fetch=async path=>{
  if(path==='/member/start')return Response.json({state:'s',proof:'p',url:'https://open.weixin.qq.com/mock'});
  if(path==='/member/exchange'||authenticated)return Response.json({member:{},items,bag:{},number:'test'});
  return Response.json({error:'session'},{status:401});
 };
 runInNewContext(readFileSync(new URL(file,import.meta.url),'utf8'),{
  URL,URLSearchParams,location,fetch,navigator:{userAgent:'MicroMessenger'},localStorage:store,sessionStorage:store,
  document:{querySelector:get,querySelectorAll:()=>[]},window:{addEventListener(){}},history:{replaceState(){}}
 });
 await new Promise(resolve=>setImmediate(resolve));
 return {target,get};
}
const first=await load('shop.js',sample.link,false);
assert.equal(first.target,'/member/'+new URL(sample.link).search);
assert.equal((await load('member.js',first.target,false)).target,'https://open.weixin.qq.com/mock');
const back=await load('member.js','/member/#state=s&code=mock',false);
assert.equal(back.target,new URL(sample.link).pathname+new URL(sample.link).search+'#returned');
for(const href of [sample.link,back.target]){
 const view=await load('shop.js',href,true);
 assert.equal(view.get('#title').textContent,'Raspberry Candy');
 assert.ok(view.get('#panel').innerHTML.includes('奶咖豆'));
 assert.ok(view.get('#add').textContent.includes('24.00'));
 assert.ok(view.get('dialog').open);
}
assert.equal((await load('shop.js',back.target,false)).target,undefined);
assert.equal((await load('member.js','/member/?sku=https://example.org',true)).target,undefined);
console.log('notice and return checks passed');
