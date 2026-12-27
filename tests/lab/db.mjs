// Base de test jetable : Postgres en mémoire (PGlite) + le minimum de Supabase + toutes les migrations du dépôt.
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { prepare } from './prepare.mjs';
const D=new URL('../../supabase/migrations/',import.meta.url);
const files=()=>fs.readdirSync(D).sort().map(f=>[f,fs.readFileSync(new URL(f,D),'utf8')]);
export const make=(upto=99)=>prepare(new PGlite(),files(),upto);
