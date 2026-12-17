import {randomUUID} from 'node:crypto';

// Local simulation only. No merchant credentials, payment SDK or external notifications.
export async function paymentTable(db){
 await db(`CREATE TABLE IF NOT EXISTS test_wx_cashier(
   wx text PRIMARY KEY REFERENCES test_members(wx), token text UNIQUE NOT NULL,
   request jsonb NOT NULL, expires timestamptz NOT NULL)`);
}
export async function prepare(db,wx,data,receipt,send){
 const token=randomUUID();
 const {address,bookRev,method,used,coupon,rev}=data;
 const request={address,bookRev,method,used,coupon,rev,quote:receipt};
 const [intent]=await db(`INSERT INTO test_wx_cashier(wx,token,request,expires)
   VALUES ($1,$2,$3::text::jsonb,clock_timestamp()+interval '15 minutes')
   ON CONFLICT(wx) DO UPDATE SET token=excluded.token,request=excluded.request,expires=excluded.expires
   RETURNING expires`,[wx,token,JSON.stringify(request)]);
 return send(200,{token,reference:reference(token),expires:intent.expires,amount:receipt.total,currency:'AUD'});
}
export const reference=token=>'WX-SIM-'+token.slice(0,23).toUpperCase();
export async function lookup(db,wx,input,send){
 const ref=input?.reference;
 if(typeof ref!=='string'||!/^WX-SIM-[A-F0-9-]{23}$/.test(ref))return send(400,{error:'format'});
 const [row]=await db(`SELECT id,receipt FROM test_mock_orders
   WHERE wx=$1 AND receipt->'payment'->>'reference'=$2`,[wx,ref]);
 if(row)return send(200,{status:row.receipt.refunded?'refunded':'paid',id:row.id,amount:row.receipt.payment.amount});
 const [intent]=await db('SELECT token FROM test_wx_cashier WHERE wx=$1 AND expires>clock_timestamp()',[wx]);
 return send(200,{status:intent&&reference(intent.token)===ref?'pending':'unconfirmed'});
}
export async function resolvePayment(db,wx,input){
 const {token,outcome}=input||{};
 if(typeof token!=='string'||token.length!==36||!['success','cancel','fail'].includes(outcome))
  return {status:400,error:'invalid'};
 if(outcome!=='success'){
  const rows=await db('DELETE FROM test_wx_cashier WHERE wx=$1 AND token=$2 AND expires>clock_timestamp() RETURNING token',[wx,token]);
  return rows.length?{outcome}:{status:409,error:'expired'};
 }
 const [record]=await db('SELECT request FROM test_wx_cashier WHERE wx=$1 AND token=$2 AND expires>clock_timestamp()',[wx,token]);
 if(!record)return {status:409,error:'expired'};
 return {request:record.request,token};
}
