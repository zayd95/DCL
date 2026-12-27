// La vraie fonction Supabase « assistant », exécutée dans Node sur la base de test, avec les droits de la personne.
import { build } from 'esbuild'; import { createClient } from '@supabase/supabase-js'; import path from 'node:path'; import os from 'node:os'; import fs from 'node:fs'; import { restFor } from './rest-core.mjs';
const b64=(o)=>Buffer.from(JSON.stringify(o)).toString('base64url');
export const token=(sub)=>`${b64({alg:'HS256',typ:'JWT'})}.${b64({sub,role:'authenticated',exp:4102444800})}.c2ln`;
const sub=(h)=>{try{return JSON.parse(Buffer.from(h.authorization.split('.')[1],'base64url').toString()).sub}catch{return undefined}};
/** fetch vers la base de test ; panne(url,method) permet de simuler une coupure. */
export function dbFetch(db,panne=()=>false){ const handle=restFor(db);
  return async(u,i={})=>{ const url=new URL(String(u)),h=Object.fromEntries(new Headers(i.headers)),method=i.method??'GET',id=sub(h);
    if(url.pathname==='/auth/v1/user')return Response.json({id,aud:'authenticated',role:'authenticated',email:'x@test'});
    if(panne(url,method))throw new TypeError('fetch failed');
    const o=await handle({method,headers:h},url,i.body?JSON.parse(i.body):undefined,id?{sub:id,role:'authenticated'}:{role:'anon'}).catch(e=>({status:400,json:{message:e.message,code:e.code}}));
    return new Response(o.json===undefined||o.status===204?null:JSON.stringify(o.json),{status:o.status,headers:{'content-type':'application/json',...(o.range?{'content-range':o.range}:{})}}); }; }
export const clientFor=(db,uid,panne)=>createClient('http://base.test','anon',{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:'Bearer '+token(uid)},fetch:dbFetch(db,panne)},realtime:{transport:class{}}});
/** gemini(corps) rend les « parts » du modèle : aucune vraie IA n'est appelée. */
export async function serveAssistant(db,{gemini=()=>[],panne}={}){
  const out=path.join(os.tmpdir(),`assistant-${process.pid}-${Math.random().toString(36).slice(2)}.mjs`);
  await build({entryPoints:[new URL('../../supabase/functions/assistant/index.ts',import.meta.url).pathname],bundle:true,format:'esm',outfile:out,logLevel:'silent',plugins:[{name:'deno',setup(b){
    b.onResolve({filter:/^npm:/},a=>({path:a.path,namespace:'npm'})); b.onLoad({filter:/.*/,namespace:'npm'},()=>({contents:`export const createClient=globalThis.__createClient`}));}}]});
  let served; const f=dbFetch(db,panne);
  globalThis.__createClient=(u,k,o={})=>createClient(u,k,{...o,global:{...(o.global??{}),fetch:f},realtime:{transport:class{}}});
  globalThis.Deno={env:{get:k=>({SUPABASE_URL:'http://base.test',SUPABASE_ANON_KEY:'anon',GEMINI_API_KEY:'test'})[k]},serve:x=>{served=x}};
  await import(out); fs.unlinkSync(out);
  return async(uid,body)=>{ const real=globalThis.fetch; globalThis.fetch=async(u,i)=>{ if(!String(u).includes('generativelanguage'))throw new Error('appel inattendu '+u); return Response.json({candidates:[{content:{parts:gemini(JSON.parse(i.body))}}]}); };
    try{ const r=await served(new Request('http://assistant.test/',{method:'POST',headers:{authorization:'Bearer '+token(uid)},body:JSON.stringify(body)})); return r.json(); } finally{globalThis.fetch=real;} };
}
