import { generateText, Output } from 'ai';
import { z } from 'zod';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { intentSchema,routingPrompt } from '../src/hub/brain/chatPreview.js';

const bodySchema=z.object({
  text:z.string().trim().min(1).max(700),
  file:z.boolean(),
  attached:z.boolean(),
  last:z.enum(['file','stock','payment','discussion','clarify']).nullable(),
  draft:z.boolean(),
  history:z.array(z.object({question:z.string().max(700),answer:z.string().max(1200)})).max(3)
});
let since=0, requests=0;
export default async function handler(req:IncomingMessage & {body?:unknown}, res:ServerResponse){
  const send=(status:number,value:unknown={})=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'private, no-store'});res.end(JSON.stringify(value));};
  // Only the protected Vercel preview branch; not a production endpoint.
  if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='codex/oury-chat-unique')return send(404);
  if(req.method!=='POST'||req.headers['sec-fetch-site']!=='same-origin')return send(405);
  const data=bodySchema.safeParse(req.body);
  if(!data.success)return send(400);
  if(Date.now()-since>60000){since=Date.now();requests=0;}
  if(++requests>25)return send(429);
  try {
    const {output}=await generateText({model:'openai/gpt-4.1-mini',system:routingPrompt,prompt:JSON.stringify(data.data),output:Output.object({schema:intentSchema}),temperature:0,maxRetries:0,maxOutputTokens:450,abortSignal:AbortSignal.timeout(12000)});
    return send(200,output);
  } catch { return send(503); }
}
