import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 8798, BASE = `http://127.0.0.1:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'eitango-'));
let srv;
before(async () => {
  srv = spawn('npx', ['wrangler', 'dev', '--port', PORT, '--persist-to', dir], { detached: true, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + '/api/scores')).ok) return; } catch {} await new Promise(r => setTimeout(r, 500)); }
  throw new Error('wrangler dev が起動しない');
});
after(() => process.kill(-srv.pid));

const tok = c => c.repeat(40), put = (t, body, h = {}) =>
  fetch(BASE + '/api/scores', { method: 'PUT', headers: { authorization: 'Bearer ' + t, ...h }, body: JSON.stringify(body) });
const list = async () => (await fetch(BASE + '/api/scores')).json();

test('ランキング: 自己ベストだけ残る', async () => {
  const { id } = await (await put(tok('a'), { n: ' もち\u0000 ', y: 3000 })).json();
  await put(tok('b'), { n: 'B', y: 5000 });
  await put(tok('a'), { n: '店長', y: 1000 });
  const l = await list();
  assert.deepEqual(l.rank.map(r => [r.n, r.y]), [['B', 5000], ['店長', 3000]]);
  assert.equal(l.rank[1].id, id);
  assert.ok(!JSON.stringify(l).includes(tok('a')));
});
test('ランキング: 不正な記録を断る', async () => {
  const ok = { n: 'x', y: 100 };
  for (const b of [{ n: '' }, { y: 1e17 }, { y: 1000010 }, { y: 101 }, { y: '100' }])
    assert.equal((await put(tok('c'), { ...ok, ...b })).status, 400);
  assert.equal((await put('short', ok)).status, 401);
  assert.equal((await put(tok('c'), ok, { origin: 'https://evil.example' })).status, 403);
});
