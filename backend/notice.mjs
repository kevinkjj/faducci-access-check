const safe=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export function card(p){
 const v=p.options.find(o=>o.ok&&o.stock>0)||p.options[0];
 if(!v||!Number.isInteger(p.i)||!Number.isSafeInteger(v.price)||v.price<=0||!/^[a-f0-9]{24}$/.test(v.key))return null;
 return {name:p.name+' · '+p.type,brand:p.brand,notes:p.notes,price:v.size+' · A$'+(v.price/100).toFixed(2),
  available:!!v.ok&&v.stock>0,image:'https://faducci-cn-preview.onrender.com/images/'+p.i+'.webp',
  link:'https://faducci-wx-openid.onrender.com/member/shop.html?sku='+v.key};
}
export function article(item,cover,url){
 if(!item?.available||!cover||!/^https?:\/\/[^/]+\.qpic\.cn\//.test(url))throw Error('material');
 const line=(s,style='')=>'<p style="text-align:center;color:#183d30;margin:14px 0;'+style+'">'+safe(s)+'</p>';
 const content=line('CAFE FADUCCI   /   MELBOURNE','letter-spacing:2px;font-size:13px')+
  line(item.name,'font-size:22px;font-weight:bold')+line(item.brand+' · '+item.notes)+
  '<p style="text-align:center"><img style="width:58%;height:auto" src="'+safe(url)+'"></p>'+
  line(item.price,'font-size:21px;font-weight:bold')+
  line('点击文末「阅读原文」，查看这款咖啡并加入购物袋。')+
  line('本人预览 · 测试商城仅模拟结账，不扣款、不发货。','font-size:13px;color:#687369');
 return {article_type:'news',title:'新品预览｜'+item.name,author:'CAFE FADUCCI',digest:item.notes+' · '+item.price+' · 阅读原文选购（测试）',
  content,thumb_media_id:cover,content_source_url:item.link,need_open_comment:0};
}
