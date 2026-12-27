// Ce que Supabase fournit, réduit au strict nécessaire, puis les migrations dans l'ordre.
export const STUB=`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create publication supabase_realtime;
create schema auth;create table auth.users(id uuid primary key default gen_random_uuid(),email text,phone text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',last_sign_in_at timestamptz,created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub','')::uuid $$;
create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role' $$;
grant usage on schema auth to anon,authenticated,service_role;grant execute on all functions in schema auth to anon,authenticated,service_role;
grant usage on schema public to anon,authenticated,service_role;
alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
alter default privileges in schema public grant all on functions to anon,authenticated,service_role;
alter default privileges in schema public grant all on sequences to anon,authenticated,service_role;
create schema vault;create table vault.secrets(name text primary key,secret text);create view vault.decrypted_secrets as select name,secret decrypted_secret from vault.secrets;
create function vault.create_secret(s text,n text) returns uuid language sql as $$ insert into vault.secrets values(n,s);select gen_random_uuid() $$;
create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid,bucket_id text,name text,owner uuid);
create function storage.foldername(n text) returns text[] language sql as $$ select string_to_array(n,'/') $$;
create schema cron;create table cron.job(jobname text,schedule text,command text);create function cron.schedule(a text,b text,c text) returns bigint language sql as $$ insert into cron.job values(a,b,c);select 1::bigint $$;create function cron.unschedule(a text) returns boolean language sql as $$ delete from cron.job where jobname=a;select true $$;
create schema net;create function net.http_post(url text,headers jsonb default '{}',body jsonb default '{}',timeout_milliseconds int default 1) returns bigint language sql as $$ select 1::bigint $$;`;
export async function prepare(db,migrations,upto=99){
  await db.exec(STUB);
  for(const [f,sql] of migrations){
    const n=Number(f.slice(12,14)); if(n>upto) continue;
    const s=sql.replace(/create extension[^;]*;/g,'');
    try{await db.exec(s)}catch(e){throw new Error(f+': '+e.message)}
  }
  return db;
}
