import {randomUUID} from 'node:crypto';
const states=['ACT','NSW','NT','QLD','SA','TAS','VIC','WA'];
const provinces='北京 天津 河北 山西 内蒙古 辽宁 吉林 黑龙江 上海 江苏 浙江 安徽 福建 江西 山东 河南 湖北 湖南 广东 广西 海南 重庆 四川 贵州 云南 西藏 陕西 甘肃 青海 宁夏 新疆'.split(' ');
export const regions={AU:states,CN:provinces};
export function clean(a){
 if(!a||!['AU','CN'].includes(a.country))return;
 const cn=a.country==='CN',out={country:a.country};
 for(const [key,max] of Object.entries({name:50,phone:24,region:15,city:60,district:60,street:140,zip:6})){
  if(!cn&&key==='district')continue;
  const s=a[key];
  if(typeof s!=='string'||!s.trim()||s.length>max||/[\x00-\x1f\x7f]/.test(s))return;
  out[key]=s.trim();
 }
 const phone=out.phone.replace(/[\s()-]/g,'');
 if(!regions[a.country].includes(out.region)||
   !(cn?/^(?:\+?86)?1[3-9]\d{9}$/:/^(?:\+?61|0)[23478]\d{8}$/).test(phone)||
   !(cn?/^\d{6}$/:/^\d{4}$/).test(out.zip))return;
 out.phone=phone;
 return out;
}
export async function addressBook(db,wx){
 const [row]=await db('SELECT rev,entries FROM test_addresses WHERE wx=$1',[wx]);
 return row||{rev:'empty',entries:[]};
}
export async function editBook(db,wx,data,send){
 const book=await addressBook(db,wx);
 if(data?.action==='list')return send(200,{...book,regions});
 if(data?.rev!==book.rev)return send(409,{error:'address'});
 const entries=book.entries,index=entries.findIndex(x=>x.id===data.id);
 if(index<0&&data.id!==undefined)return send(409,{error:'address'});
 if(data.action==='save'){
  const a=clean(data.value);
  if(!a||index<0&&entries.length>=10)return send(400,{error:'invalid'});
  const entry={...a,id:data.id||randomUUID()};
  if(index<0)entries.push(entry);else entries[index]=entry;
  if(data.primary===true)entries.unshift(...entries.splice(entries.indexOf(entry),1));
 }else if(index>=0&&data.action==='delete')entries.splice(index,1);
 else if(index>=0&&data.action==='default')entries.unshift(...entries.splice(index,1));
 else return send(400,{error:'invalid'});
 const rev=randomUUID(),params=[wx,rev,JSON.stringify(entries)];
 const result=book.rev==='empty'?
  await db('INSERT INTO test_addresses(wx,rev,entries) VALUES($1,$2,$3::text::jsonb) ON CONFLICT DO NOTHING RETURNING rev',params):
  await db('UPDATE test_addresses SET rev=$2,entries=$3::text::jsonb WHERE wx=$1 AND rev=$4 RETURNING rev',[...params,book.rev]);
 return result.length?send(200,{rev,entries,regions}):send(409,{error:'address'});
}
function grams(size){
 const parts=/^(\d+)\s*(g|kg)(?:\s*×\s*(\d+))?$/.exec(size);
 if(!parts)throw Error('size');
 return Number(parts[1])*(parts[2]==='kg'?1000:1)*Number(parts[3]||1);
}
export function delivery(q,a){
 const weight=q.lines.reduce((n,l)=>n+grams(l.size)*l.qty,0);
 const extra=Math.max(0,Math.ceil(weight/500)-1);
 const methods=a.country==='AU'?
  [['standard','澳洲标准',q.subtotal>=6000?0:995,'满 A$60 免运费，否则 A$9.95'],
   ['express','澳洲加急',1595,'固定 A$15.95']]:
  [['standard','中国内地标准',1800+500*extra,'首 500 g A$18，续 500 g A$5'],
   ['express','中国内地加急',2800+800*extra,'首 500 g A$28，续 500 g A$8']];
 const destination=(a.country==='AU'?'澳大利亚 ':'中国内地 ')+a.region+' · 电话尾号 '+a.phone.slice(-4);
 return methods.map(([method,label,fee,rule])=>({...q,fee,total:q.subtotal+fee,delivery:{method,label,weight,destination,rule}}));
}
