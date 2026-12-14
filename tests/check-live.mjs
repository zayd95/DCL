// Preview check only. Never sends microphone data, user data or logs credentials.
if(process.env.VERCEL_ENV==='preview' && process.env.VERCEL_GIT_COMMIT_REF==='codex/pilotage'){
  const {gateway}=await import('@ai-sdk/gateway');
  try{
    const model='openai/gpt-realtime-mini';
    const {token,url}=await gateway.experimental_realtime.getToken({model,expiresAfterSeconds:60});
    if(!token.startsWith('vcst_'))throw Error();
    console.log('OURY: ephemeral token OK');
    if(globalThis.WebSocket)await new Promise(resolve=>{
      const ws=new WebSocket(url,gateway.experimental_realtime(model).getWebSocketConfig({token,url}).protocols);
      const timer=setTimeout(()=>done('timeout'),9000);
      let ended=false;
      function done(state){if(ended)return;ended=true;clearTimeout(timer);console.log('OURY: socket '+state);ws.close();resolve();}
      ws.onopen=()=>ws.send(JSON.stringify({type:'session-update',config:{voice:'marin',outputModalities:['audio'],turnDetection:{type:'server-vad'}}}));
      ws.onmessage=e=>{const v=JSON.parse(e.data);if(v.type==='session-updated'||v.type==='error')done(v.type);};
      ws.onerror=()=>done('error');
      ws.onclose=()=>done('closed');
    });
  }catch(e){console.log('OURY: preflight',e.name,e.statusCode||'unavailable',!!process.env.VERCEL_OIDC_TOKEN,String(e.message).replace(/[A-Za-z0-9_.-]{20,}/g,'...').slice(0,150));}
}
