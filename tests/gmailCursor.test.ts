import test from 'node:test';
import assert from 'node:assert/strict';
import { GmailReader } from '../src/capture/gmail/gmailReader';

test('changing the bank sender list rescans the full lookback window', async () => {
  const queries: string[] = [];
  const client = { listMessages: async (q: string) => { queries.push(q); return { ids: [], nextPageToken: null }; }, getMessage: async () => null } as never;
  const now = () => Date.UTC(2026, 11, 13);
  const first = new GmailReader(client, { senderQuery: '{from:a.example}', lookbackDays: 30, pageSize: 10, now });
  const page = await first.readPage(null);
  // Simulate a later run whose boundary moved forward.
  const moved = JSON.stringify({ ...JSON.parse(page.nextCursor!), boundary: Math.floor(now() / 1000) - 3600 });
  await first.readPage(moved);
  const second = new GmailReader(client, { senderQuery: '{from:a.example from:b.example}', lookbackDays: 30, pageSize: 10, now });
  await second.readPage(moved);
  assert.equal(queries.length, 3);
  const after = (q: string) => Number(/after:(\d+)/.exec(q)![1]);
  const windowStart = Math.floor(now() / 1000) - 30 * 86_400;
  assert.equal(after(queries[0]!), windowStart);
  assert.equal(after(queries[1]!), Math.floor(now() / 1000) - 3600, 'same senders keep the moved boundary');
  assert.equal(after(queries[2]!), windowStart, 'new senders restart the window');
});
