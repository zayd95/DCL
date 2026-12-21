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
const cases={document:['Quel est le numéro de facture et quand doit-on payer ?', 'Vu ces conditions, que me conseilles-tu pour protéger la caisse d’ODS si la rotation ralentit ?', 'Fais entrer cette livraison en magasin.']};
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
  if(!logs.getStore()?.statuses.length) recent.push(Date.now());
  const res=await orig(input,init);
  const row=logs.getStore();
  row?.statuses.push(res.status);
  if(res.status===429) {
    const retry=Number(res.headers.get('retry-after'));
    row.cooldown=retry;
    const err=await res.clone().json().catch(()=>({}));
    row.reason=String(err.error?.message||'').split('https:')[0].slice(0,155);
    console.log('LIMIT',row.cooldown,row.reason);
    resumeAt=Date.now()+Math.max(retry*1000||0,65000);
  }
  return res;
};
const app=express();
app.use(express.json());
app.post('/api/interpret',async(req,res)=>{
  const row=requests.get(req.get('X-Benchmark'))||{statuses:[]};
  const id=req.get('X-Benchmark');
  if(!id||!Object.values(cases).flat().includes(req.body.text))return res.sendStatus(400);
  if(req.body.documentText?.includes('REC-123'))row.usedDocument=true;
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
let resumeAt=0;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const recent=[];
async function pace(){
  if(!live)return;
  const now=Date.now();
  while(recent.length && recent[0]<now-63000) recent.shift();
  if(recent.length>=5 || now<resumeAt){
    const delay=Math.max(recent.length>=5?recent[0]+64000-now:0,resumeAt-now);
    await wait(delay);
  }
}
async function run(key,w) {
  const ctx=await browser.newContext({viewport:{width:w,height:844},isMobile:w===390,hasTouch:w===390,serviceWorkers:'block'});
  const page=await ctx.newPage();
  page.setDefaultTimeout(12000);
  await page.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.abort());
  await page.goto(base+(key==='depot'?'?depot':''));
  await page.locator('textarea').waitFor();
  const before=!!await page.getByText('Mon fichier',{exact:true}).count();
  const intercepted=before&&key==='excel';
  if(key==='document'){
    await page.getByLabel('Joindre une photo ou des fichiers').click();
    const chooser=page.waitForEvent('filechooser');
    await page.getByText('Choisir des fichiers',{exact:false}).click();
    const picker=await chooser;
    if(await picker.element().getAttribute('accept')!==null)throw Error('Restricted picker');
    await picker.setFiles('tests/eval/bon.pdf');
    await page.getByLabel('Retirer bon.pdf').waitFor();
  }
  if(key==='excel'){
    if(before)await page.getByText('Mon fichier',{exact:true}).click();
    await page.locator(before?'input[aria-label="Inventaire local"]':'input[multiple]').setInputFiles('tests/eval/inventaire.xlsx');
    await (before?page.getByText('Lancer le plan'):page.getByLabel('Retirer inventaire.xlsx')).waitFor();
  }
  for(const [i,q] of cases[key].entries()){
    if(key!=="depot" && !intercepted) await pace();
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
    const raw=JSON.stringify({id,before,status,...requests.get(id),...info,answer:answer.slice(0,12000)});
    for(let off=0;off<raw.length;off+=1300) console.log('MEASURE',id,off,raw.slice(off,off+1300));
    if(i===1 && (!requests.get(id)?.answerModel || !requests.get(id)?.usedDocument || !/r[eé]ception/i.test(answer.split('Voir le texte extrait')[0])))throw Error('Advice not grounded');
    if(i===2){
      const dlg=page.getByRole('dialog');
      await dlg.getByText('Cartons comptés').waitFor({timeout:8000});
      const fields=await dlg.locator('select,input').evaluateAll(els=>els.map(x=>x.value));
      const rows=await page.evaluate(async()=> (await (await window.testLedger).query("select quantity from v_stock_lots where sku='POU'")).rows);
      console.log('REVIEW',w,JSON.stringify(fields),rows.length);
      if(fields[0]!=='REC-123'||fields[3]!=='POU'||fields[6]!=='100'||fields[7]!==''||rows.length)throw Error('Incorrect receipt');
    }
    if(i===0&&(!answer.includes('REC-123') || !/facture/i.test(answer) || !/r[eé]ception/i.test(answer) || !requests.get(id)?.answerModel || info.wide))throw Error('Document response incorrect');
    console.log('OURY_RESULT',id,status||'local',requests.get(id)?.meaning?.action||'none',info.ms);
    if(requests.get(id)?.cooldown!=null && [...requests.values()].filter(r=>r.cooldown!=null).length>=2)throw Error('Gateway busy');
  }
  await ctx.close();
}
try {
  bin.setGraphicsMode=false;
  browser=await chromium.launch({args:bin.args.filter(x=>!['--single-process','--disable-web-security'].includes(x)),executablePath:await bin.executablePath()});
  console.log('OURY_START',browser.version(),live);
  // One conversation at a time. Identical viewport mapping on both builds.
  for(const width of [390,1366])await run('document',width);
  console.log('OURY_END',requests.size);
} finally {
  await browser?.close();
  server.close();
}
