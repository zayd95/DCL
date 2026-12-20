import { readFileSync, readdirSync } from 'node:fs';
import { once } from 'node:events';
import express from 'express';
import bin from '@sparticuz/chromium';
import { chromium } from 'playwright-core';
import handler from '../../api/interpret.ts';
import { isolated } from '../../backend/isolated.ts';
import { AsyncLocalStorage } from 'node:async_hooks';

const live=isolated && process.env.VERCEL_GIT_COMMIT_REF==='codex/oury-evaluation';
if(!live && !process.argv.includes('--dry')) throw Error('Private evaluation only');
const cases=JSON.parse(readFileSync('tests/eval/scenarios.json'));
for (const f of readdirSync('dist/assets').filter(f=>f.endsWith('.js')))
  if (/sb_publishable_|upvxglsoscvqtkdfekpi/.test(readFileSync('dist/assets/'+f,'utf8'))) throw Error('Unexpected client');
const requests=new Map();
const logs=new AsyncLocalStorage();
globalThis.ouryMetric=(name,value)=>{const row=logs.getStore(); if(row)row[name]=value};
const orig=globalThis.fetch;
globalThis.fetch=async(input,init)=>{
  const url=new URL(input?.url||input);
  if(url.hostname!=='ai-gateway.vercel.sh')throw Error('Destination refused');
  if(!live)throw Error('Offline');
  const res=await orig(input,init);
  const row=logs.getStore();
  row?.statuses.push(res.status);
  return res;
};
const app=express();
app.use(express.json());
app.post('/api/interpret',async(req,res)=>{
  const row={statuses:[]};
  const id=req.get('X-Benchmark');
  if(!id||!Object.values(cases).flat().includes(req.body.text))return res.sendStatus(400);
  requests.set(id,row);
  const start=performance.now();
  await logs.run(row,()=>handler(req,res));
  row.api=Math.round(performance.now()-start);
});
app.use(express.static('dist'));
const server=app.listen(0,'127.0.0.1');
await once(server,'listening');
const base='http://127.0.0.1:'+server.address().port+'/';
let browser;
async function run(key,w) {
  const ctx=await browser.newContext({viewport:{width:w,height:844},isMobile:w===390,hasTouch:w===390,serviceWorkers:'block'});
  const page=await ctx.newPage();
  page.setDefaultTimeout(12000);
  await page.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.abort());
  await page.goto(base+(key==='depot'?'?depot':''));
  await page.locator('textarea').waitFor();
  const before=!!await page.getByText('Mon fichier',{exact:true}).count();
  const intercepted=before&&key==='excel';
  if(key==='excel'){
    if(before)await page.getByText('Mon fichier',{exact:true}).click();
    await page.locator(before?'input[aria-label="Inventaire local"]':'input[multiple]').setInputFiles('tests/eval/inventaire.xlsx');
    await (before?page.getByText('Lancer le plan'):page.getByLabel('Retirer inventaire.xlsx')).waitFor();
  }
  for(const [i,q] of cases[key].entries()){
    const id=[w,key,i].join('-');
    let status;
    await page.setExtraHTTPHeaders({'X-Benchmark':id});
    const report=r=>{if(r.url().endsWith('/api/interpret'))status=r.status()};
    page.on('response',report);
    await page.locator('textarea').fill(q);
    await page.evaluate(()=>{
      window.onset=undefined;
      window.watch?.disconnect();
      const target=document.querySelector('.hub-assistant .overflow-y-auto');
      window.watch=new MutationObserver(()=>{
        if(target.querySelector(':scope > .rounded-bl-md:not([aria-label])'))window.onset??=performance.now()-window.submitAt;
      });
      window.watch.observe(target,{subtree:true,childList:true});
      document.querySelector('form').addEventListener('submit',()=>window.submitAt=performance.now(),{once:true,capture:true});
    });
    await page.getByLabel('Envoyer',{exact:true}).click();
    if(intercepted)await page.waitForTimeout(50);
    const node=intercepted?page.locator('[role=alert]').last():page.locator('.hub-assistant .items-start > .rounded-bl-md').nth(i);
    const answer=await node.innerText({timeout:52000});
    const info=await page.evaluate(()=>({
      ms:Math.round(performance.now()-window.submitAt),first:window.onset?Math.round(window.onset):null,
      wide:document.documentElement.scrollWidth>innerWidth,
      drafts:Object.keys(localStorage).filter(k=>k.startsWith('oury.rep.')).map(k=>JSON.parse(localStorage[k]).value),
      links:[...document.querySelectorAll('details a')].map(a=>a.href),
    }));
    page.off('response',report);
    console.log('OURY_RESULT '+JSON.stringify({id,before,status, ...requests.get(id), ...info,answer:answer.slice(0,12000)}));
  }
  await ctx.close();
}
try {
  bin.setGraphicsMode=false;
  browser=await chromium.launch({args:bin.args.filter(x=>!['--single-process','--disable-web-security'].includes(x)),executablePath:await bin.executablePath()});
  console.log('OURY_START',browser.version(),live);
  for(const width of [390,1366]){
    const start=Date.now();
    const keys=Object.keys(cases);
    await Promise.all([0,1,2].map(async()=>{while(keys.length){
      const key=keys.shift();
      try{await run(key,width)}catch(err){console.log('OURY_ERROR',key,width,err.message.split('\n')[0].slice(0,200))}
    }}));
    if(live && width===390)await new Promise(r=>setTimeout(r,Math.max(0,63000-(Date.now()-start))));
  }
  console.log('OURY_END',requests.size);
} finally {
  await browser?.close();
  server.close();
}
