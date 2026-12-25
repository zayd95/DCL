import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { accountJournal } from '../src/hub/brain/accountJournal';

test(
  'Two clients share direction memory, isolated identities, retries and private alarms',
  { timeout: 90000 },
  async () => {
    const db = new PGlite();
    const sql = (path: string) => readFileSync('supabase/' + path, 'utf8');
    const [owner, worker, ceo] = [1, 2, 3].map((i) => '00000000-0000-0000-0000-00000000000' + i);
    const login = (id: string) =>
      db.exec(
        `reset role; select set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated"}',false); set role authenticated;`,
      );
    const read = async <T>(fn: string, args: Record<string, unknown>) => {
      const vals = Object.values(args).map((x) => (typeof x === 'object' ? JSON.stringify(x) : x));
      return (
        await db.query<{ v: T }>(
          'select ' + fn + '(' + vals.map((_, i) => '$' + (i + 1)).join(',') + ') v',
          vals,
        )
      ).rows[0].v;
    };
    const claim = async () =>
      (await db.query<{ token: string; device: string }>('select * from oury_alarm_claim()')).rows;
    try {
      await db.exec(sql('tests/00_supabase_stub.sql'));
      for (const f of readdirSync('supabase/migrations')
        .filter((f) => f.endsWith('.sql'))
        .sort())
        await db.exec(sql('migrations/' + f).replace('create extension if not exists pgcrypto;', ''));
      await db.exec(sql('proposals/oury_journal.sql'));
      await db.exec(`
 insert into auth.users(id,email) values ('${owner}','a@example.invalid'),('${worker}','b@example.invalid'),('${ceo}','c@example.invalid');
 update profiles set role='manager',active=true where id='${ceo}';
 insert into direction_pair(owner_id,ceo_id) values ('${owner}','${ceo}');
 insert into push_subscriptions(user_id,endpoint,p256dh,auth) values ('${owner}','test1','x','y'),('${owner}','test2','x','y'),('${ceo}','other','x','y');`);
      const phone = accountJournal(read, owner),
        desktop = accountJournal(read, owner);
      await login(owner);
      const due = new Date(Date.now() - 120000).toISOString().slice(0, 16);
      await phone.run({ kind: 'save', text: 'Awa Test', due });
      const snapshot = await desktop.load();
      assert.equal(snapshot.journal.items[0].text, 'Awa Test');
      await desktop.run({ kind: 'save', id: 1, text: 'Awa Test corrigé', due });
      assert.equal((await phone.load()).journal.items[0].text, 'Awa Test corrigé');
      assert.equal(
        await read('oury_journal_save', {
          p_owner: owner,
          p_revision: snapshot.revision,
          p_journal: snapshot.journal,
        }),
        false,
      );
      await assert.rejects(claim);
      await assert.rejects(db.query('select * from oury_journals'));
      await login(ceo);
      await assert.rejects(phone.load, /refusé/);
      assert.deepEqual((await accountJournal(read, ceo).load()).journal.items, []);
      await login(worker);
      await assert.rejects(accountJournal(read, worker).load, /refusé/);
      await db.exec('reset role; set role service_role');
      const claims = await claim();
      assert.equal(claims.length, 2);
      assert.doesNotMatch(JSON.stringify(claims), /Awa/);
      assert.deepEqual(await claim(), []);
      await read('oury_alarm_ack', { p_token: claims[0].token });
      await db.exec(
        "reset role; update oury_alarm_delivery set retry_at=now()-interval '1 minute'; set role service_role",
      );
      const retry = await claim();
      assert.equal(retry.length, 1);
      assert.equal(retry[0].device, claims[1].device);
      await login(owner);
      await desktop.run({ kind: 'done', id: 1 });
      await db.exec(
        "reset role; update oury_alarm_delivery set retry_at=now()-interval '1 minute'; set role service_role",
      );
      assert.deepEqual(await claim(), []);
      await login(owner);
      await phone.run({ kind: 'forget', id: 1, reminder: true });
      assert.deepEqual((await desktop.load()).journal.items, []);
    } finally {
      await db.close();
    }
  },
);

test('Background delivery uses generic alerts and acknowledges accepted subscriptions only', async () => {
  const { deliverAlarms } = await import('../supabase/functions/engine/alarms');
  const sent: string[] = [],
    acks: string[] = [];
  const result = await deliverAlarms(
    ['ok', 'offline', 'unknown'].map((device) => ({ device, token: device, tag: 'oury-1' })),
    async (device) => ({
      endpoint: device === 'unknown' ? 'https://example.invalid' : 'https://web.push.apple.com/' + device,
      auth: 'x',
      p256dh: 'y',
    }),
    async (sub, body) => {
      if (sub.endpoint.endsWith('offline')) throw Error();
      sent.push(body);
    },
    async (token) => {
      acks.push(token);
    },
  );
  assert.deepEqual(acks, ['ok']);
  assert.deepEqual(result, { accepted: 1, pending: 2 });
  assert.deepEqual(JSON.parse(sent[0]), { title: 'OURY', body: 'Un rappel est à consulter.', tag: 'oury-1' });
});
