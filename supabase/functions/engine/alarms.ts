type Claim = { device: string; token: string; tag: string };
type Subscription = { endpoint: string; p256dh: string; auth: string };
export async function deliverAlarms(
  claims: Claim[],
  lookup: (device: string) => Promise<Subscription | null>,
  send: (sub: { endpoint: string; keys: { p256dh: string; auth: string } }, body: string) => Promise<void>,
  ack: (token: string) => Promise<void>,
) {
  let accepted = 0;
  // Only devices selected by the claim RPC. Never include the reminder text,
  // customer identity or amount on a lock screen.
  for (let offset = 0; offset < claims.length; offset += 5) {
    await Promise.allSettled(
      claims.slice(offset, offset + 5).map(async (item) => {
        const row = await lookup(item.device);
        if (!row) return;
        const url = new URL(row.endpoint);
        if (
          url.protocol !== 'https:' ||
          url.username ||
          url.password ||
          url.port ||
          !['web.push.apple.com', 'fcm.googleapis.com', 'updates.push.services.mozilla.com'].includes(
            url.hostname,
          )
        )
          return;
        await send(
          { endpoint: row.endpoint, keys: { auth: row.auth, p256dh: row.p256dh } },
          JSON.stringify({
            title: 'OURY',
            body: 'Un rappel est à consulter.',
            tag: item.tag,
          }),
        );
        await ack(item.token);
        accepted++;
      }),
    );
  }
  return { accepted, pending: claims.length - accepted };
}
