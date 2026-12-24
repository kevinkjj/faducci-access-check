import {createHash} from "node:crypto";
// The gateway only contacts its own preconfigured private test backend.
// No request can change that destination, supply headers or select production.
export const actions=["start","status","pay","cancel"];
export function gateway(env=process.env,request=fetch) {
  if(!env.CARD_SERVICE_ORIGIN || !env.CARD_SERVICE_ACCESS) return null;
  const origin=new URL(env.CARD_SERVICE_ORIGIN);
  if(origin.protocol!=="https:" || origin.origin!==env.CARD_SERVICE_ORIGIN ||
     origin.port || env.CARD_SERVICE_ACCESS.length<24) throw Error("Invalid private service");
  return async (action,body)=>{
    if(!actions.includes(action) || body?.environment!=="sandbox")
      return {status:400,data:{error:"input"}};
    const response=await request(origin.origin+"/card/"+action,{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(55000),
      headers:{"OAI-Sites-Authorization":"Bearer "+env.CARD_SERVICE_ACCESS,
               "Content-Type":"application/json"},
      body:JSON.stringify(body),
    });
    if (!response.ok) return {status:[400,404,409,429].includes(response.status)?response.status:503,
      data:{error:"unconfirmed"}};
    const result=await response.json();
    if (result.environment!=="sandbox" || body.ticket!==result.ticket || result.currency!=="AUD" ||
        (result.appId && !result.appId.startsWith("sandbox-"))) throw Error("Unexpected response");
    const fields=["environment","status","ticket","currency","total","items","shipping","subtotal",
                  "fulfillment","location","appId","verified","receipt"];
    const data=Object.fromEntries(fields.filter(k=>Object.hasOwn(result,k)).map(k=>[k,result[k]]));
    return {status:200,data};
  };
}
export function paymentPage(template,script) {
  // Both inputs are deployment assets. No cart, identity or URL is inserted.
  const js=script.toString("utf8").replace(/\r\n?/g,"\n");
  const marker='<script src="/pay.js"></script>';
  if(/<\/script/i.test(js)||!template.includes(marker))throw Error("Invalid payment asset");
  const hash=createHash("sha256").update(js).digest("base64");
  const page=Buffer.from(template.toString("utf8").replace(marker,()=>"<script>"+js+"</script>"));
  const policy=[
  "default-src 'none'", "base-uri 'none'", "frame-ancestors 'none'",
  "form-action https://api.squareupsandbox.com",
  "script-src 'sha256-"+hash+"' https://sandbox.web.squarecdn.com",
  "connect-src 'self' https://sandbox.web.squarecdn.com https://pci-connect.squareupsandbox.com https://o160250.ingest.sentry.io",
  "frame-src 'self' https://sandbox.web.squarecdn.com https://api.squareupsandbox.com",
  "style-src 'self' 'unsafe-inline' https://sandbox.web.squarecdn.com",
  "img-src 'self' data: https://*.squarecdn.com",
  "font-src https://square-fonts-production-f.squarecdn.com https://d1g145x70srn7h.cloudfront.net"
].join("; ");
  return {page,policy};
}
