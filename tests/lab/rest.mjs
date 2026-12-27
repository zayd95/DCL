// Serveur HTTP de test autour de rest-core.
import http from 'node:http';
import { restFor } from './rest-core.mjs';
export { OWNER } from './rest-core.mjs';
export const jwt=(sub,role='authenticated')=>{const b=(o)=>Buffer.from(JSON.stringify(o)).toString('base64url');return b({alg:'HS256',typ:'JWT'})+'.'+b({sub,role,aud:'authenticated',exp:4102444800,email:sub.slice(-2)+'@test'})+'.c2ln';};
export function serve(db,port,extra){
  const handle=restFor(db);
  const server=http.createServer(async(req,res)=>{
    const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*','access-control-expose-headers':'*'};
    if(req.method==='OPTIONS'){res.writeHead(204,cors);return res.end();}
    const url=new URL(req.url,'http://x');const chunks=[];for await(const c of req)chunks.push(c);
    const raw=Buffer.concat(chunks);let body;try{body=raw.length?JSON.parse(raw):undefined;}catch{body=raw;}
    let claims=null;try{claims=JSON.parse(Buffer.from((req.headers.authorization||'').split('.')[1],'base64url'));}catch{}
    const send=(o)=>{const h={...cors,'content-type':'application/json'};if(o.range)h['content-range']=o.range;res.writeHead(o.status,h);res.end(o.json===undefined?undefined:JSON.stringify(o.json));};
    try{
      if(url.pathname.startsWith('/rest/v1/')){const o=await handle(req,url,body,claims);return send(o);}
      const e=await extra?.(req,url,body,claims,raw); if(e)return send(e);
      send({status:404,json:{message:'not found '+url.pathname}});
    }catch(e){if(process.env.DEBUG)console.log(req.method,url.pathname+url.search,'→',e.message);send({status:e.code==='42501'?403:400,json:{message:e.message,code:e.code}});}
  });
  return new Promise(r=>server.listen(port,()=>r(server)));
}
