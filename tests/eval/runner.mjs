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
  const row={statuses:[]};
  const id=req.get('X-Benchmark');
  if(!id||!Object.values(cases).flat().includes(req.body.text))return res.sendStatus(400);
  if(req.body.brief){Object.assign(row,requests.get(id));row.privateFacts=Object.keys(req.body.brief.facts);row.depth=req.body.brief.previous.length;}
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
  page.setDefaultTimeout(35000);
  await page.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.abort());
  await page.goto(base+(key==='catalogueStock'?'?demo-catalogue':key==='depot'?'?depot':['review','brain','reminder','namedReminder'].includes(key)?'?simulation':''));
  await page.locator('textarea').waitFor();
  const ledger=()=>page.evaluate(async()=> (await (await window.testLedger).query("select sku,quantity::int as qty,depot_code from v_stock_lots order by sku")).rows);
  const positive=key==='agentNames'||key==='agentFree';
  if(positive) {
    await page.evaluate(async sql=>{await (await window.testLedger).exec(sql)},readFileSync('tests/recette/agents.sql','utf8'));
    const paid=await page.evaluate(async()=> (await (await window.testLedger).query('select sum(amount_xof)::int as paid from payments')).rows[0].paid);
    if(paid!==7200||(await ledger()).find(x=>x.sku==='POU')?.qty!==10)throw Error('Invalid fixture');
  }
  const accounts=()=>page.evaluate(async()=> (await (await window.testLedger).query("select (select sum(balance_xof) from v_receivables) due,(select sum(amount_xof) from payments) paid,(select max(paid_at) from payments) last_date,(select count(*) from invoices) invoices")).rows);
  if(['resumeClient','client'].includes(key))await page.evaluate(async sql=>{await (await window.testLedger).exec(sql)},readFileSync('tests/recette/client.sql','utf8'));
  const startBook=JSON.stringify(await accounts());
  const startPayments=await page.evaluate(async()=> (await (await window.testLedger).query('select count(*)::int as n from payments')).rows[0].n);
  if(['review','brain','reminder','namedReminder','resumeClient','client'].includes(key))console.log('BOOK',startBook);
  const initial=JSON.stringify(await ledger());
  if(key==='review'){
    await page.getByRole('button',{name:/Point du jour|Bilan du vendredi/}).click();
    const report=(await page.locator('.hub-assistant .items-start > .rounded-bl-md').first().innerText()).replace(/\s/g,'');
    if(!['REG01','41000F','200000Fdus','600000Fconfiés','10cartonsàécouler'].every(x=>report.includes(x))) throw Error('Review figures');
    console.log('OURY_REVIEW',w,'verified');
  }
  const before=!!await page.getByText('Mon fichier',{exact:true}).count();
  const intercepted=before&&key==='excel';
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
    await page.getByLabel('Message à OURY',{exact:true}).fill(q);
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
    const node=intercepted?page.locator('[role=alert]').last():page.locator('.hub-assistant .items-start > .rounded-bl-md').nth(key==='review'?i+1:i);
    const answer=await node.innerText({timeout:85000});
    const info=await page.evaluate(()=>({
      ms:Math.round(performance.now()-window.submitAt),first:window.onset?Math.round(window.onset):null,
      wide:document.documentElement.scrollWidth>innerWidth,
      drafts:Object.keys(sessionStorage).filter(k=>k.startsWith('oury.rep.')).map(k=>JSON.parse(sessionStorage[k]).value),
      links:[...document.querySelectorAll('details a')].map(a=>a.href),
    }));
    page.off('response',report);
    const raw=JSON.stringify({id,before,status,...requests.get(id),...info,answer:answer.slice(0,12000)});
    for(let off=0;off<raw.length;off+=1300) console.log('MEASURE',id,off,raw.slice(off,off+1300));
    console.log('OURY_RESULT',id,status||'local',requests.get(id)?.meaning?.action||'none',info.ms);
    if(key==='review' && live){
      const row=requests.get(id);
      if(!row?.answerModel || row.privateFacts?.length!==8 || !row.depth || info.wide || !row.statuses.includes(200))throw Error('Live synthesis missing '+id);
    }
    if(key==='reminder'||key==='namedReminder'){
      const body=await page.getByLabel('Message à relire',{exact:true}).last().inputValue({timeout:1200}).catch(()=>'');
      const compact=body.replace(/\s+/g,'');
      const ok=i===cases[key].length-1 ? compact.includes('41000')&&!/29000|Awa|Malick|retard|Depotek/.test(compact) && answer.includes('rien envoyé') : answer.replace(/\s+/g,'').includes(i===0?'41000':'29000');
      console.log('REMINDER_CHECK',id,ok,body.slice(0,250));
    }
    if(key==='agentNames'||key==='agentFree'){
      const compact=answer.replace(/\s+/g,'');
      const checks=[answer.includes('Réassort')&&['Client témoin','rythme médian 7 j','dans 3 j'].every(t=>answer.includes(t)),
        answer.includes('Marge et DLC')&&['REG01','2carton(s)/jour','200F','400F'].every(t=>compact.includes(t)),
        answer.includes('Exposition commerciale')&&['800000','600000','200000'].every(n=>compact.includes(n))];
      const ok=checks.every((v,j)=>v===(i===3||j===i)) && answer.includes('Depotek') && !info.wide;
      console.log('REPORT_CHECK',id,ok);
    }
    if(['availability','physical','catalogueStock'].includes(key) && live) {
      const model=requests.get(id);
      if(status!==200 || !model?.routeModel || !model?.statuses.includes(200)) throw Error('Live model not verified '+id);
    }
    if(key==='catalogueStock'){
      const normalized=answer.replace(/[\u00a0\u202f]/g,' ');
      const tilapia=normalized.split('\n').filter(l=>/tilapia|TIL-0113/i.test(l));
      const expected=[450,2100][i];
      const excluded=[2100,450][i];
      const hasQty=(qty)=>tilapia.some(l=>l.endsWith(String(qty))||l.endsWith(qty.toLocaleString('fr-FR').replace(/\u202f/g,' ')));
      const ok=normalized.includes('Depotek · stock physique') && hasQty(expected) && !hasQty(excluded) && !info.wide;
      console.log('CATALOGUE_STOCK_CHECK',id,ok);
      if(!ok) throw Error('Incorrect scoped Tilapia quantity '+id);
    }
    if(key==='availability' ||key==='physical'){
      const balance=JSON.parse(initial);
      for(const [sku,label] of [['TH','ALMADIES 2 · ODS'],['SO','FOIRE · BOXUS']]){
        const expected=i===0 || (key==='availability'?sku==='SO':sku==='TH');
        const qty=balance.find(r=>r.sku===sku).qty;
        if(!answer.includes('Depotek · stock physique') || answer.includes(label+' · '+qty+' cartons')!==expected || (!expected && answer.includes(label)) || info.wide)
          throw Error('Incorrect inventory response '+id);
      }
      console.log('STOCK_CHECK',id,true);
    }
    if(requests.get(id)?.cooldown!=null && [...requests.values()].filter(r=>r.cooldown!=null).length>=2)throw Error('Gateway busy');
  }
  if(JSON.stringify(await ledger())!==initial)throw Error('stock modified');
  if(key!=='depot'){
    const row=await page.evaluate(async()=> (await (await window.testLedger).query("select jsonb_array_length(rep_snapshot()->'events') as events, (select count(*)::int from payments) as payments")).rows[0]);
    if(row.events!==2||row.payments!==startPayments)throw Error('commercial ledger modified');
  }
  if(['review','brain','reminder','namedReminder','resumeClient','client'].includes(key)&&JSON.stringify(await accounts())!==startBook)throw Error('ledger changed');
  console.log('LEDGER',key,initial);
  await ctx.close();
}
try {
  bin.setGraphicsMode=false;
  browser=await chromium.launch({args:bin.args.filter(x=>!['--single-process','--disable-web-security'].includes(x)),executablePath:await bin.executablePath()});
  console.log('OURY_START',browser.version(),live);
  // One conversation at a time. Identical viewport mapping on both builds.
  const selected=JSON.parse(readFileSync('tests/eval/selection.json'));
  for(const [key,w] of [['review',390],['review',1366],['reminder',390],['namedReminder',1366],['brain',390],['resumeClient',390],['client',390],['excel',390],['rep',390],['variants',1366],['web',1366],['depot',390],['entities',1366],
                        ['strategy',1366],['reasoning',390],['culture',390],['unseen',1366],['availability',390],['physical',1366],['catalogueStock',390],['agentNames',390],['agentFree',1366]]) {
    if(selected.length&&!selected.includes(key))continue;
    try{await run(key,w)}catch(err){
      console.log('OURY_ERROR',key,w,err.message.split('\n')[0].slice(0,200));
      if(err.message==='Gateway busy')break;
    }
  }
  console.log('OURY_END',requests.size);
} finally {
  await browser?.close();
  server.close();
}
