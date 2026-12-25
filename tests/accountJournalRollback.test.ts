import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const sql = (file: string) => readFileSync('supabase/' + file, 'utf8');
const upgrade = sql('migrations/20261225115400_oury_direction_journal_and_private_reminders.sql');
const owner = '00000000-0000-0000-0000-000000000001';
const login = `select set_config('request.jwt.claims','{"sub":"${owner}","role":"authenticated"}',false); set role authenticated;`;

test(
  'Journal migration over 022 and existing draft storage rolls back without changing previous data',
  { timeout: 90000 },
  async () => {
    let db = new PGlite();
    try {
      await db.exec(sql('tests/00_supabase_stub.sql'));
      for (const f of readdirSync('supabase/migrations')
        .filter((f) => f.endsWith('.sql') && f < '20261219000024')
        .sort())
        await db.exec(sql('migrations/' + f).replace('create extension if not exists pgcrypto;', ''));
      await db.exec(`insert into auth.users(id,email) values ('${owner}','owner@example.invalid');
      insert into direction_pair(owner_id) values ('${owner}');
      ${login}
      insert into oury_memory(slot,revision,payload) values ('work',gen_random_uuid(),'{"data":"unmodified"}');
      reset role; checkpoint;`);
      const backup = await db.dumpDataDir();
      const checkOld = async () => {
        assert.deepEqual(
          (
            await db.query(
              "select payload->>'data' as draft,to_regclass('public.oury_journals') as journal from public.oury_memory",
            )
          ).rows,
          [{ draft: 'unmodified', journal: null }],
        );
      };
      await db.exec('begin;' + upgrade + '\nrollback;');
      await checkOld();
      await db.exec('begin;' + upgrade + '\ncommit;');
      await db.exec(login);
      const save = `select oury_journal_save('${owner}',0,'{"next":2,"items":[{"id":1,"text":"Test"}]}')`;
      await db.query(save);
      await db.exec('reset role;' + sql('proposals/oury_journal_disable.sql') + login);
      await assert.rejects(db.query(save), /permission denied/);
      assert.deepEqual((await db.query("select payload->>'data' as draft from oury_memory")).rows, [
        { draft: 'unmodified' },
      ]);
      await db.exec('reset role');
      assert.deepEqual((await db.query('select revision from public.oury_journals')).rows, [{ revision: 1 }]);
      await db.close();
      db = new PGlite({ loadDataDir: backup });
      await checkOld();
    } finally {
      await db.close();
    }
  },
);
