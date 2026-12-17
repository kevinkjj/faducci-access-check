// The data is supplied only to the test service. Never infer identity from client input.
export function loadSnapshot(raw) {
  if (!raw) return null;
  try {
    const s=JSON.parse(raw);
    const date=value=>typeof value==='string' && /^\d{4}-\d\d-\d\d$/.test(value);
    const tags=(list,values)=>Array.isArray(list)&&list.every(x=>values.includes(x));
    if (!/^[0-9a-f]{64}$/.test(s.shop) || !/^FD-[A-F0-9]{12}$/.test(s.number) ||
        !/^\w\*{3}@[a-zA-Z0-9.-]+$/.test(s.email) || !date(s.asOf) || !date(s.joined) ||
        !['en','zh-Hans','zh-Hant','ja','ko'].includes(s.locale) ||
        !tags(s.drinks,['milk','filter','black','drip']) ||
        !tags(s.flavours,['floral','fruit','chocolate','fermented']) ||
        !Number.isSafeInteger(s.orders) || s.orders<0 ||
        typeof s.hasName!=='boolean'||typeof s.hasAddress!=='boolean')return null;
    const {asOf,email,joined,locale,drinks,flavours,orders,hasName,hasAddress}=s;
    return {shop:s.shop,number:s.number,profile:{asOf,email,joined,locale,drinks,flavours,orders,hasName,hasAddress}};
  }catch{return null}
}
export function viewMember(row,snapshot){
  if(!row)return null;
  const {number,joined,shop}=row;
  const member={number,joined,linked:!!shop};
  if(shop && shop===snapshot?.shop && number===snapshot?.number) member.profile=snapshot.profile;
  return member;
}
