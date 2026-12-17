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
 return send(200,{token,expires:intent.expires,amount:receipt.total,currency:'AUD'});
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
