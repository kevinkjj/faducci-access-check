// Only new simulated receipts are eligible. All money is in AUD cents.
const levels=[
 {name:'普通会员',threshold:0,rate:10},
 {name:'银卡',threshold:30000,rate:12},
 {name:'金卡',threshold:80000,rate:15},
 {name:'黑金',threshold:200000,rate:20}
];
export function account(orders){
 let balance=0,spend=0;
 const history=[];
 for(const {id,created,receipt:{reward:r,refunded}} of orders){
  if(!r)continue;
  history.push({id,at:created,earned:r.earned,used:r.used});
  if(refunded)history.push({id,at:refunded,refund:true,earned:r.earned,used:r.used});
  else{
   spend+=r.net;
   balance+=r.earned-r.used;
  }
 }
 history.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)||Number(!!b.refund)-Number(!!a.refund));
 const level=levels.filter(l=>l.threshold<=spend).at(-1);
 const next=levels.find(l=>l.threshold>spend);
 return {balance,spend,level,next,history:history.slice(0,30)};
}
export function applyPoints(q,wallet,used=0){
 const {balance,level}=wallet;
 const max=Math.max(0,Math.min(Math.floor(balance/100),Math.floor(q.subtotal/500)))*100;
 if(!Number.isSafeInteger(used)||used<0||used%100||used>max)return null;
 const discount=used*5,net=q.subtotal-discount;
 const earned=Math.floor(net*level.rate/1000);
 return {...q,total:net+q.fee,reward:{balance,max,net,discount,used,earned,level:level.name,rate:level.rate}};
}
export async function historyFor(db,wx){
 return db('SELECT id,receipt,created FROM test_mock_orders WHERE wx=$1 ORDER BY created DESC,id DESC',[wx]);
}
