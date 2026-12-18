import test from 'node:test';
import assert from 'node:assert/strict';
import {VoiceSession,spoken} from '../src/hub/brain/voice';
import {countStep,followUp,shiftReply,shiftRequest,type Draft} from '../src/hub/brain/shift';
import {salesQuestion} from '../src/hub/pilot/commercial';

function harness(){
  const sent:string[]=[], replies:SpeechSynthesisUtterance[]=[];
  let listens=0;
  class Mic {
    onend!:()=>void;
    onresult!:(e:unknown)=>void;
    onerror!:(e:unknown)=>void;
    start(){listens++;active=this;}
    abort(){this.onend();}
    hear(transcript:string,isFinal=true){
      this.onresult({results:[Object.assign([{transcript}],{isFinal})]});
    }
  }
  let active:Mic;
  const host={
    webkitSpeechRecognition:Mic,
    SpeechSynthesisUtterance:class{constructor(public text:string){}},
    speechSynthesis:{cancel(){},speak(u:SpeechSynthesisUtterance){replies.push(u)}},
  } as unknown as Window;
  const session=new VoiceSession(host,()=>{},t=>sent.push(t));
  session.start();
  return {session,sent,replies,mic:()=>active,listens:()=>listens};
}
const wait=()=>new Promise(r=>setTimeout(r,400));
test('Tour par tour, répétition sans nouvelle requête, stop vocal',async()=>{
  const {session,mic,replies,listens,sent}=harness();
  const first=mic();
  first.hear('combien',false);
  first.hear('Combien on a encaissé ?');
  first.onend();first.onend();
  assert.equal(session.phase,'waiting');
  session.reply('**125 000 F**');
  assert.equal(replies[0].text,'125 000 francs CFA');
  assert.equal(listens(),1);
  replies[0].onend!(null!);
  await wait();
  assert.equal(listens(),2);
  mic().hear('Répète.');mic().onend();
  assert.equal(replies[1].text,replies[0].text);
  replies[1].onend!(null!);
  await wait();
  mic().hear('Stop !');mic().onend();
  assert.deepEqual(sent,['Combien on a encaissé ?']);
  assert.equal(session.phase,'idle');
});
test('Annulation, refus micro et transcription partielle sans envoi',()=>{
  for(const mode of ['abort','partial','denied']){
    const {session,mic,sent}=harness();
    const rec=mic();
    rec.hear('Vends 500',false);
    if(mode==='abort')session.stop();
    if(mode==='denied')rec.onerror({error:'not-allowed'});
    rec.onend();rec.hear('Vends 500');rec.onend();
    assert.equal(session.phase,mode==='partial'?'review':'idle');
    assert.deepEqual(sent,[]);
    session.stop();
  }
});
test('Arrêt avant confirmation, aucune reprise après une réponse tardive',async()=>{
  const {session,mic,replies,listens}=harness();
  mic().hear('Transfert');mic().onend();session.reply('Confirmer',true);
  replies[0].onend!(null!);
  assert.equal(session.phase,'idle');
  session.start();mic().hear('Point dépôt');mic().onend();session.stop();
  session.reply('Trop tard');
  await wait();
  assert.equal(listens(),2);
  assert.equal(replies.length,1);
  assert.match(spoken('20 × 300 FCFA'),/20 fois 300 francs CFA/);
});
const now=Date.parse('2026-12-14T00:01:00Z');
const read=async<T>(fn:string,args:Record<string,unknown>)=>{
  assert.equal(fn,'direction_receipts');
  assert.equal(args.p_start,args.p_end);
  return ['especes','cheque','wave'].map((method,i)=>({method,amount:(i+1)*100000,day:args.p_start})) as T;
};
test('Journal réel par date et relance hier, chèques hors caisse',async()=>{
  const first=shiftRequest('Combien on a encaissé aujourd’hui ?')!;
  assert.equal(first.focus,'caisse');
  assert.equal(shiftRequest('Et hier ?'),null);
  const second=shiftRequest('Et hier ?','caisse')!;
  const result=(await shiftReply(second,read,now)).replaceAll(' ','');
  assert.match(result,/2026-12-13/);
  assert.match(result,/100000 F en espèces/);
  assert.match(result,/200000 F.*300000 F/);
  assert.equal(shiftRequest('Caisse de Foire'),null);
});
test('Comptage guidé sans révéler le montant attendu, contrôle des espèces',async()=>{
  const start:Draft={request:shiftRequest('Clôture de caisse')!,started:now,values:[]};
  let step=countStep(start,'',now);
  assert.match(step.answer!,/compté/);
  for(const value of ['120 000 francs CFA','30 000','10 000','zéro'])
    step=countStep(step.draft!,value,now);
  assert.match(await shiftReply(start.request,read,now,step.count),/concordant/);
  assert.equal(countStep(start,'annule',now).draft,undefined);
  assert.equal(countStep(start,'9',now+610000).draft,undefined);
  assert.equal(countStep(start,'50 ou 60',now).draft?.values.length,0);
});
test('Ajustements du dépôt, journal tronqué identifié',async()=>{
  const response=await shiftReply(shiftRequest('Point dépôt')!,async<T>(name:string)=>{
    assert.equal(name,'operations_day');
    return {journal:Array(501).fill({kind:'perte',title:'Perte',detail:'Lot A',by:'test'})} as T;
  },now);
  assert.match(response,/partiel/);
  assert.match(response,/500 pertes/);
});
test('Modifier une simulation en plusieurs tours sans rejouer une vente',()=>{
  const first='Moussa veut 50 cartons à 19 500';
  const second=followUp('Et s’il verse 500 000 ?',first)!;
  const third=followUp('Et pour 60 cartons ?',second)!;
  assert.deepEqual(salesQuestion(third),{kind:'simulation',name:'moussa',qty:60,price:19500,upfront:500000});
  assert.equal(followUp('Et pour 60 cartons ?', 'Vends 50 cartons'),null);
});
test('Corriger le dernier chiffre et accepter les montants usuels',()=>{
  const start:Draft={request:shiftRequest('Vérifie ma caisse')!,started:now,values:[]};
  const step=countStep(start,'2 millions',now);
  assert.deepEqual(step.draft?.values,[2000000]);
  assert.deepEqual(countStep(step.draft!,'corrige',now).draft?.values,[]);
  assert.equal(shiftRequest('Combien avons-nous encaissé hier ?')?.yesterday,true);
  assert.equal(followUp('Et à 15,500 ?', 'Jean veut 5 cartons à 12000'),null);
});
test('OURY interruption ignores a cancelled utterance and resumes once',async()=>{
  const {session,mic,replies,listens,sent}=harness();
  session.prefs={lang:'wo-SN',voice:'',rate:0.85,style:'Bref'};
  mic().hear('Oury');mic().onend();session.reply('Test');
  assert.equal(replies[0].lang,'wo-SN');
  assert.equal(replies[0].rate,0.85);
  session.interrupt();
  replies[0].onend!(null!);
  await wait();
  assert.equal(listens(),2);
  mic().hear('OURY, stop.');mic().onend();
  assert.deepEqual(sent,['Oury']);
  assert.equal(session.phase,'idle');
});
test('Deuxième message incomplet gardé pour envoi explicite, une fois',async()=>{
  const {session,mic,replies,sent}=harness();
  mic().hear('Point caisse');mic().onend();
  session.reply('Réponse');
  replies[0].onend!(null!);
  await wait();
  const second=mic();
  second.hear('Et hier',false);
  second.onend();
  assert.equal(session.phase,'review');
  assert.deepEqual(sent,['Point caisse']);
  session.advance();session.advance();second.onend();
  assert.deepEqual(sent,['Point caisse','Et hier']);
  session.stop();
});
test('Envoi malgré événement end absent, jamais de doublon',async()=>{
  const {session,mic,sent}=harness();
  const old=mic();
  old.hear('Point dépôt');
  await new Promise(r=>setTimeout(r,740));
  old.onend();old.hear('Autre');
  assert.deepEqual(sent,['Point dépôt']);
  session.stop();
});
test('Quatre messages manuels de suite, la synthèse rend le micro',()=>{
  const {session,mic,sent,replies}=harness();
  session.manual=true;
  for(let i=0;i<4;i++){
    if(i) session.advance();
    mic().hear('Message '+i);mic().onend();
    assert.equal(sent.length,i);
    session.advance();
    session.reply('OK');
    replies[i].onend!(null!);
    assert.equal(session.phase,'idle');
  }
  assert.equal(sent.length,4);
  session.stop();
});
test('Toucher la sphère pendant la dictée envoie le texte affiché',()=>{
  const {session,mic,sent}=harness();
  mic().hear('Point dépôt',false);
  session.advance();
  assert.deepEqual(sent,['Point dépôt']);
  session.stop();
});
test('La lecture bloquée sans événement de fin libère le tour suivant',async()=>{
  const {session,mic,replies,listens}=harness();
  const synth=(session as unknown as {host:{speechSynthesis:{speaking:boolean}}}).host.speechSynthesis;
  mic().hear('Bonjour');mic().onend();
  session.reply('Bonjour');
  replies[0].onstart!(null!);
  synth.speaking=false;
  await new Promise(r=>setTimeout(r,1100));
  assert.equal(listens(),2);
  replies[0].onend!(null!);
  assert.equal(session.phase,'listening');
  session.stop();
});

test('Direct reports microphone failures separately from relay failures', async () => {
  const { directAudioError } = await import('../src/hub/brain/voice');
  assert.match(directAudioError(new DOMException('test detail', 'NotAllowedError')), /Micro non autorisé/);
  assert.match(directAudioError(new DOMException('test detail', 'NotFoundError')), /Micro indisponible/);
  assert.match(directAudioError(), /voix en direct est indisponible/);
  assert.doesNotMatch(directAudioError(new Error('private test detail')), /private test detail/);
});
