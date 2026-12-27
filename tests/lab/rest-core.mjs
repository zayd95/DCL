// Mini PostgREST sur PGlite : assez pour supabase-js tel que DEPOTEK l'utilise.
export const OWNER='00000000-0000-0000-0000-000000000001';
const q=(s)=>'"'+String(s).replace(/"/g,'""')+'"';
function splitTop(s){const out=[];let d=0,c='',qt=false;for(const ch of s){if(ch==='"')qt=!qt;if(!qt){if(ch==='(')d++;if(ch===')')d--;if(ch===','&&!d){out.push(c);c='';continue;}}c+=ch;}if(c)out.push(c);return out;}
/** Une requête REST → une transaction avec les droits de la personne (RLS). */
export function restFor(db){
  let fks=null; let chain=Promise.resolve();
  const rel=async(tx)=>fks??=(await tx.query(`select c.conrelid::regclass::text a,(select attname from pg_attribute where attrelid=c.conrelid and attnum=c.conkey[1]) ac,c.confrelid::regclass::text b,(select attname from pg_attribute where attrelid=c.confrelid and attnum=c.confkey[1]) bc from pg_constraint c where contype='f'`)).rows;
  async function handle(req,url,body,claims){
    return chain=chain.catch(()=>{}).then(()=>db.transaction(async(tx)=>{
      await rel(tx);
      await tx.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify(claims??{})]);
      await tx.exec(`set local role ${claims?.role==='service_role'?'service_role':claims?.sub?'authenticated':'anon'}`);
      const path=url.pathname.replace('/rest/v1/','');
      if(path.startsWith('rpc/')){
        const fn=path.slice(4); const args=body??{}; const keys=Object.keys(args);
        const meta=(await tx.query(`select p.proretset s, t.typname t, p.proargnames n, (select array_agg(format_type(x,null)) from unnest(p.proargtypes) x) at from pg_proc p join pg_type t on t.oid=p.prorettype where p.proname=$1 and pronamespace='public'::regnamespace`,[fn])).rows[0];
        if(!meta){return {status:404,json:{message:'function not found '+fn}};}
        const vals=keys.map(k=>{const v=args[k];return v!==null&&typeof v==='object'?JSON.stringify(v):v===null?null:String(v);});
        const list=keys.map((k,i)=>`${q(k)}=>$${i+1}::text::${meta.at[meta.n.indexOf(k)]}`).join(',');
        if(meta.s){const r=await tx.query(`select coalesce(json_agg(x),'[]') j from public.${q(fn)}(${list}) x`,vals);return {status:200,json:r.rows[0].j};}
        if(meta.t==='void'){await tx.query(`select public.${q(fn)}(${list})`,vals);return {status:204};}
        const r=await tx.query(`select to_jsonb(public.${q(fn)}(${list})) j`,vals);return {status:200,json:r.rows[0].j};
      }
      const table=path; const P=[]; const p=(v)=>{P.push(v);return '$'+P.length;};
      const sp=url.searchParams;
      const op=(col,expr)=>{ // expr: op.value
        let neg=false; if(expr.startsWith('not.')){neg=true;expr=expr.slice(4);}
        const i=expr.indexOf('.');const o=expr.slice(0,i);let v=expr.slice(i+1);let s;
        const T={eq:'=',neq:'<>',gt:'>',gte:'>=',lt:'<',lte:'<='};
        if(T[o])s=`${col}${o==='eq'||o==='neq'?`::text ${T[o]} ${p(v)}`:` ${T[o]} ${p(v)}`}`;
        else if(o==='like'||o==='ilike')s=`${col}::text ${o} ${p(v.replace(/\*/g,'%'))}`;
        else if(o==='is')s=`${col} is ${v==='null'?'null':v}`;
        else if(o==='in'){const L=splitTop(v.slice(1,-1)).map(x=>x.replace(/^"|"$/g,''));s=L.length?`${col}::text in (${L.map(p).join(',')})`:'false';}
        else throw new Error('op '+o);
        return neg?`not (${s})`:s;
      };
      const embeds={}; // alias -> {sql}
      const build=(tbl,alias,select,filters)=>{
        const cols=[];const joins=[];
        for(let it of splitTop(select.replace(/\s+/g,''))){
          const m=it.match(/^(?:(\w+):)?(\w+)(!inner)?\((.*)\)$/);
          if(!m){cols.push(it==='*'?`${alias}.*`:`${alias}.${q(it)}`);continue;}
          const name=m[1]||m[2],t=m[2];
          const one=fks.find(f=>f.a===tbl&&f.b===t);const many=!one&&fks.find(f=>f.a===t&&f.b===tbl);
          if(!one&&!many)throw new Error(`no fk ${tbl}->${t}`);
          const a=alias+'_'+name;const sub=build(t,a,m[4],filters.filter(f=>f.path[0]===name).map(f=>({...f,path:f.path.slice(1)})));
          const on=one?`${a}.${q(one.bc)}=${alias}.${q(one.ac)}`:`${a}.${q(many.ac)}=${alias}.${q(many.bc)}`;
          const where=[on,...sub.where].join(' and ');
          joins.push(one?`left join lateral (select row_to_json(z) j from (select ${sub.cols} from ${q(t)} ${a} ${sub.joins} where ${where} limit 1) z) ${a}_j on true`
            :`left join lateral (select coalesce(json_agg(z),'[]') j from (select ${sub.cols} from ${q(t)} ${a} ${sub.joins} where ${where}) z) ${a}_j on true`);
          cols.push(`${a}_j.j as ${q(name)}`);
          if(m[3])sub.need=true;
          build.extra.push(...(m[3]?[{alias,cond:`${a}_j.j is not null`}]:[]));
        }
        return {cols:cols.join(','),joins:joins.join(' '),where:filters.filter(f=>f.path.length===1).map(f=>op(`${alias}.${q(f.path[0])}`,f.expr)).concat(build.extra.filter(e=>e.alias===alias).map(e=>e.cond))};
      };
      build.extra=[];
      const reserved=new Set(['select','order','limit','offset','on_conflict','columns','or','and']);
      const filters=[...sp].filter(([k])=>!reserved.has(k)).map(([k,v])=>({path:k.split('.'),expr:v}));
      const ors=sp.getAll('or').map(o=>'('+splitTop(o.slice(1,-1)).map(c=>{const i=c.indexOf('.');return op('t.'+q(c.slice(0,i)),c.slice(i+1));}).join(' or ')+')');
      const prefer=req.headers.prefer||'';const accept=req.headers.accept||'';
      const single=accept.includes('vnd.pgrst.object');
      const wrap=(rows,count,from=0)=>{
        if(single){if(rows.length!==1)return {status:406,json:{code:'PGRST116',message:'JSON object requested, multiple (or no) rows returned',details:`The result contains ${rows.length} rows`}};return {status:200,json:rows[0]};}
        return {status:200,json:rows,range:`${rows.length?`${from}-${from+rows.length-1}`:'*'}/${count??'*'}`};
      };
      if(req.method==='GET'||req.method==='HEAD'){
        const b=build(table,'t',sp.get('select')||'*',filters);const where=[...b.where,...ors];const W=where.length?' where '+where.join(' and '):'';
        const from=`from ${q(table)} t ${b.joins}${W}`;
        let count;if(/count=exact/.test(prefer))count=(await tx.query(`select count(*)::int c ${from}`,P)).rows[0].c;
        const ord=(sp.get('order')||'').split(',').filter(Boolean).map(o=>{const [c,...r]=o.split('.');return `t.${q(c)} ${r.includes('desc')?'desc':'asc'}${r.includes('nullsfirst')?' nulls first':r.includes('nullslast')?' nulls last':''}`;}).join(',');
        const lim=sp.get('limit')?` limit ${Number(sp.get('limit'))}`:'',off=sp.get('offset')?` offset ${Number(sp.get('offset'))}`:'';
        const rows=req.method==='HEAD'?[]:(await tx.query(`select row_to_json(x) j from (select ${b.cols} ${from}${ord?' order by '+ord:''}${lim}${off}) x`,P)).rows.map(r=>r.j);
        return wrap(rows,count);
      }
      const ret=/return=representation/.test(prefer);
      if(req.method==='POST'){
        const rows=Array.isArray(body)?body:[body];const out=[];
        for(const r of rows){const ks=Object.keys(r);P.length=0;
          const j=p(JSON.stringify(r));const conf=/resolution=ignore/.test(prefer)?' on conflict do nothing':/resolution=merge/.test(prefer)?` on conflict (${(sp.get('on_conflict')||'id').split(',').map(q)}) do update set ${ks.map(k=>`${q(k)}=excluded.${q(k)}`)}`:'';
          const x=await tx.query(`insert into ${q(table)} (${ks.map(q)}) select ${ks.map(q)} from jsonb_populate_record(null::${q(table)},${j}::jsonb)${conf}${ret?' returning *':''}`,P);if(ret)out.push(...x.rows);}
        return ret?{...wrap(out),status:single&&out.length!==1?406:201}:{status:201};
      }
      const W=[...filters.filter(f=>f.path.length===1).map(f=>op(q(f.path[0]),f.expr))];
      if(req.method==='PATCH'){const ks=Object.keys(body);const j=p(JSON.stringify(body));
        const x=await tx.query(`update ${q(table)} set (${ks.map(q)})=(select ${ks.length===1?'row(':''}${ks.map(q)}${ks.length===1?')':''} from jsonb_populate_record(null::${q(table)},${j}::jsonb))${W.length?' where '+W.join(' and '):''}${ret?' returning *':''}`.replace(/set \(([^)]+)\)=\(select row\(([^)]+)\) from/,'set $1=(select $2 from'),P);
        return ret?wrap(x.rows):{status:204};}
      if(req.method==='DELETE'){const x=await tx.query(`delete from ${q(table)}${W.length?' where '+W.join(' and '):''}${ret?' returning *':''}`,P);return ret?wrap(x.rows):{status:204};}
      return {status:405};
    }));
  }
  return handle;
}
