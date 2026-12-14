import {gateway} from '@ai-sdk/gateway';

const recent=new Map<string,number[]>();
type Req={method?:string; headers:Record<string,string|string[]|undefined>};
type Res={setHeader:(name:string,value:string)=>void;status:(code:number)=>{json:(data:unknown)=>unknown}};

export default async function handler(req:Req,res:Res) {
  res.setHeader('Cache-Control','private, no-store');
  const reject=(code:number)=>res.status(code).json({error:'Session vocale indisponible'});
  if(req.method!=='POST') return reject(405);
  const auth=req.headers.authorization;
  if(typeof auth!=='string'||!/^Bearer [\w.-]{20,6000}$/.test(auth))return reject(401);
  const url=process.env.VITE_SUPABASE_URL||'https://upvxglsoscvqtkdfekpi.supabase.co';
  const apikey=process.env.VITE_SUPABASE_PUBLISHABLE_KEY||'sb_publishable_BG7V4BDEqWZ-p0cXunFZ1w_MKlAqIKU';
  try {
    // The RPC checks auth.uid(), active status and the configured direction pair.
    const check=await fetch(url+'/rest/v1/rpc/direction_mode',{
      method:'POST',headers:{authorization:auth,apikey,'content-type':'application/json'},
      body:'{}',signal:AbortSignal.timeout(5000),redirect:'error'
    });
    if(!check.ok)return reject(check.status===401?401:403);
    const role=await check.json();
    if(role!=='Super Admin'&&role!=='CEO')return reject(403);
    const now=Date.now();
    const hits=(recent.get(role)||[]).filter(t=>now-t<60000);
    if(hits.length>=5)return reject(429);
    recent.set(role,[...hits,now]);
    const {token,url:socket,expiresAt}=await gateway.experimental_realtime.getToken({
      model:'openai/gpt-realtime-mini',expiresAfterSeconds:60,
    });
    if(!token.startsWith('vcst_')||new URL(socket).origin!=='wss://ai-gateway.vercel.sh')return reject(502);
    return res.status(200).json({token,url:socket,expiresAt});
  }catch{return reject(503);}
}
