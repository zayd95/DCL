import { build } from 'esbuild';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const folder = process.env.OURY_ENGINE_SOURCE || 'supabase/functions/engine';
test('Engine keeps the scheduled scan and requires both authorization and opt-in for alarms', async () => {
  const bundle = await build({
    entryPoints: [folder + '/index.ts'],
    bundle: true,
    write: false,
    format: 'iife',
    plugins: [
      {
        name: 'offline',
        setup(builder) {
          builder.onResolve({ filter: /^npm:/ }, (args) => ({ path: args.path, namespace: 'offline' }));
          builder.onLoad({ filter: /.*/, namespace: 'offline' }, (args) => ({
            contents: args.path.includes('web-push')
              ? 'export default {setVapidDetails(){},sendNotification(){throw Error("No network")}}'
              : 'export const createClient=()=>globalThis.admin',
          }));
        },
      },
    ],
  });
  for (const enabled of [false, true]) {
    let handler: (r: Request) => Promise<Response>;
    const calls: string[] = [];
    const chain: any = {
      order: () => chain,
      select: () => chain,
      eq: () => chain,
      limit: () => ({ data: [] }),
      update: () => chain,
      is: () => chain,
    };
    const admin = {
      from: () => chain,
      rpc: async (name: string) => {
        calls.push(name);
        return {
          data:
            name === 'verify_cron_secret'
              ? true
              : name === 'vapid_keys'
                ? { public: 'test', private: 'test' }
                : name === 'oury_alarm_claim'
                  ? []
                  : 0,
        };
      },
    };
    runInNewContext(bundle.outputFiles[0].text, {
      admin,
      Response,
      URL,
      Deno: {
        env: { get: (key: string) => (key === 'OURY_ACCOUNT_ALARMS' && enabled ? 'enabled' : undefined) },
        serve: (fn: typeof handler) => (handler = fn),
      },
    });
    assert.equal((await handler!(new Request('https://test.invalid'))).status, 401);
    assert.deepEqual(calls, []);
    const reply = await handler!(
      new Request('https://test.invalid', { headers: { 'x-cron-secret': 'fixture' } }),
    );
    assert.equal(reply.status, 200);
    assert.equal(calls.includes('engine_scan'), true);
    const expected = enabled && !folder.endsWith('/v5');
    assert.equal(calls.includes('oury_alarm_claim'), expected);
    assert.equal((await reply.json()).reminder_error, undefined);
  }
});
