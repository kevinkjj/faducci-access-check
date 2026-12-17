import {applyPoints} from './rewards.mjs';

// Eligibility comes from this member's non-refunded receipts, never from browser state.
export const catalog=[
 {code:'welcome',name:'新人券',value:'减 A$5',rule:'用券功能上线后首单满 A$15',min:1500},
 {code:'member',name:'会员专属券',value:'九折',rule:'银卡及以上 · 商品九折',min:0},
 {code:'save',name:'满减券',value:'减 A$10',rule:'商品满 A$60',min:6000},
 {code:'post',name:'免邮券',value:'免运费',rule:'澳洲或中国内地标准配送',min:0}
];
export function coupons(orders,wallet,paused=[]){
 const active=orders.filter(o=>o.receipt.campaign===1&&!o.receipt.refunded);
 return catalog.map(c=>{
  let reason='';
  if(active.some(o=>o.receipt.coupon?.code===c.code))reason='已使用';
  else if(c.code==='welcome'&&active.length)reason='已过首单';
  else if(c.code==='member'&&wallet.level.rate<12)reason='银卡解锁';
  if(!reason&&paused.includes(c.code))reason='已暂停';
  return {...c,reason};
 });
}
export function offersFor(cards,q){
 return cards.map(c=>{
  let reason=c.reason;
  if(!reason&&q.subtotal<c.min)reason='还差 A$'+((c.min-q.subtotal)/100).toFixed(2);
  if(!reason&&c.code==='post'){
   if(q.delivery.method!=='standard')reason='仅标准配送';
   else if(!q.fee)reason='已免邮';
  }
  const saving={welcome:500,member:Math.round(q.subtotal/10),save:1000,post:q.fee}[c.code];
  return {...c,reason,saving:reason?0:saving};
 });
}
export function price(q,wallet,offers,code='',used=0){
 const card=offers.find(c=>c.code===code);
 if(code!==''&&(!card||card.reason||!card.saving))return null;
 const coupon=card?{code,name:card.name,saving:card.saving}:null;
 const goods=q.subtotal-(coupon&&code!=='post'?coupon.saving:0);
 const priced=applyPoints({...q,subtotal:goods,fee:code==='post'?0:q.fee},wallet,used);
 return priced?{...priced,subtotal:q.subtotal,campaign:1,coupon}:null;
}
