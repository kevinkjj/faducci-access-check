import test from "node:test";
import assert from "node:assert/strict";
import {once} from "node:events";
import {randomBytes} from "node:crypto";
import {gateway} from "../card-gateway.mjs";
import {app} from "../server.mjs";

const ticket=randomBytes(32).toString("hex");
const query={environment:"sandbox",ticket};
const fake={CARD_SERVICE_ORIGIN:"https://private.example.invalid",CARD_SERVICE_ACCESS:randomBytes(32).toString("hex")};
test("private service header stays on a single fixed destination",async()=>{
  let calls=0;
  const action=gateway(fake,async(url,opt)=>{
    calls++;
    assert.equal(url,fake.CARD_SERVICE_ORIGIN+"/card/status");
    assert.equal(opt.headers["OAI-Sites-Authorization"],"Bearer "+fake.CARD_SERVICE_ACCESS);
    assert.equal(opt.redirect,"error");
    return Response.json({...query,currency:"AUD",status:"ready",secret:"internal"});
  });
  assert.equal((await action("https://example.org",query)).status,400);
  assert.equal((await action("status",{...query,environment:"production"})).status,400);
  assert.equal((await action("status",query)).data.secret,undefined);
  assert.equal(calls,1);
  assert.equal(gateway({}),null);
  assert.throws(()=>gateway({...fake,CARD_SERVICE_ORIGIN:"http://example.org"}));
  const wrong=gateway(fake,async()=>Response.json({...query,currency:"AUD",environment:"production"}));
  await assert.rejects(wrong("status",query));
});
test("card form uses sandbox only and ignores undeclared inputs", async t=>{
  const calls=[];
  const s=app({cardAction:async(a,v)=>{calls.push(a);return {status:200,data:{...v,status:"ready"}}}});
  s.listen(0,"127.0.0.1");
  await once(s,"listening");
  t.after(()=>s.close());
  const origin="http://127.0.0.1:"+s.address().port;
  const page=await fetch(origin+"/pay");
  assert.equal(page.headers.get("cache-control"),"no-store");
  assert.match(page.headers.get("content-security-policy"),/frame-src 'self' https:\/\/sandbox\.web\.squarecdn\.com/);
  const csp=page.headers.get("content-security-policy").split("; ");
  assert.ok(csp.includes("form-action https://api.squareupsandbox.com"));
  assert.ok(csp.includes("frame-src 'self' https://sandbox.web.squarecdn.com https://api.squareupsandbox.com"));
  assert.ok(csp.includes("frame-ancestors 'none'"));
  assert.match(await page.text(),/请勿输入真实卡号/);
  const script=await (await fetch(origin+"/pay.js")).text();
  assert.match(script,/card\.tokenize/);
  assert.ok(!script.includes("https://web.squarecdn.com"));
  const send=(path,body,headers={})=>fetch(origin+"/api/card/"+path,{method:"POST",body:JSON.stringify(body),
    headers:{"content-type":"application/json",...headers}}).then(r=>r.status);
  assert.equal(await send("status",{...query,environment:"production"}),400);
  assert.equal(await send("pay",query),403);
  assert.equal(await send("pay",{...query,number:"dummy"},{origin}),400);
  assert.equal(await send("status",query,{origin:"https://wrong.example"}),403);
  assert.equal(await send("status",query,{authorization:"wrong"}),403);
  assert.equal(await send("start",{...query,items:[],fulfillment:"pickup"}),400);
  assert.equal(await send("status",query),200);
  assert.deepEqual(calls,["status"]);
});
