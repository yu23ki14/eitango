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

test('ランキング: 種類ごとに自己ベストだけ残る', async () => {
  const { id } = await (await put(tok('a'), { k: 'rank', n: ' もち\u0000 ', y: 3000 })).json();
  await put(tok('b'), { k: 'rank', n: 'B', y: 5000 });
  await put(tok('a'), { k: 'rank', n: '店長', y: 1000 });
  await put(tok('a'), { k: 'pairs', n: 'A と B', y: 7000, mid: 'ABCDEF-1' });
  await put(tok('a'), { k: 'pairs', n: 'A と C', y: 6000, mid: 'ABCDEF-2' });
  const l = await list();
  assert.deepEqual(l.rank.map(r => [r.n, r.y]), [['B', 5000], ['店長', 3000]]);
  assert.deepEqual(l.pairs, [{ id, n: 'A と C', y: 7000, mid: 'ABCDEF-1' }]);
  assert.ok(!JSON.stringify(l).includes(tok('a')));
});
test('ランキング: 不正な記録を断る', async () => {
  const ok = { k: 'rank', n: 'x', y: 100 };
  for (const b of [{ k: 'zzz' }, { n: '' }, { y: 1e17 }, { y: 1000010 }, { y: 101 }, { y: '100' }, { mid: '<b>' }])
    assert.equal((await put(tok('c'), { ...ok, ...b })).status, 400);
  assert.equal((await put('short', ok)).status, 401);
  assert.equal((await put(tok('c'), ok, { origin: 'https://evil.example' })).status, 403);
});

const join_ = (room, role, key) => open(`/api/rooms/${room}?role=${role}&key=${key.repeat(20)}`);
function open(path) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}${path}`), q = [], w = [];
  const push = v => w.length ? w.shift()(v) : q.push(v);
  ws.onmessage = e => push(JSON.parse(e.data)); ws.onclose = e => push({ closed: e.code });
  return { ws, next: () => q.length ? Promise.resolve(q.shift()) : new Promise(r => w.push(r)) };
}
test('部屋: 中継・満員・つなぎ直し・退出', { timeout: 20000 }, async () => {
  assert.deepEqual(await join_('ZZZZZZ', 'guest', 'g').next(), { closed: 4404 });
  const h = join_('ABCDEF', 'host', 'h'); assert.deepEqual(await h.next(), { t: 'peer', on: false });
  const g = join_('ABCDEF', 'guest', 'g'); assert.deepEqual(await g.next(), { t: 'peer', on: true }); assert.deepEqual(await h.next(), { t: 'peer', on: true });
  h.ws.send('{"t":"x"}'); assert.deepEqual(await g.next(), { t: 'x' });
  g.ws.send('{"t":"y"}'); assert.deepEqual(await h.next(), { t: 'y' });
  assert.deepEqual(await join_('ABCDEF', 'guest', 'z').next(), { closed: 4409 });
  assert.deepEqual(await join_('ABCDEF', 'host', 'z').next(), { closed: 4409 });
  const h2 = join_('ABCDEF', 'host', 'h'); assert.deepEqual(await h2.next(), { t: 'peer', on: true });
  assert.deepEqual(await h.next(), { closed: 4000 }); assert.deepEqual(await g.next(), { t: 'peer', on: true });
  h2.ws.send('{"t":"z"}'); assert.deepEqual(await g.next(), { t: 'z' });
  g.ws.close(); assert.deepEqual(await h2.next(), { t: 'peer', on: false });
  h2.ws.close();
});
test('待合室: 2人ずつ組にし、抜けた人とは組まない', { timeout: 20000 }, async () => {
  const ready = c => new Promise(r => { c.ws.onopen = r; });
  const gone = open('/api/match'); await ready(gone); gone.ws.close(); await gone.next();
  const a = open('/api/match'); await ready(a);
  const b = open('/api/match'), [x, y] = await Promise.all([a.next(), b.next()]);
  assert.deepEqual([x.t, x.role, y.role], ['match', 'host', 'guest']);
  assert.equal(x.code, y.code); assert.match(x.code, /^[A-HJ-NP-Z2-9]{6}$/);
  const c = open('/api/match'), d = open('/api/match'), [z] = await Promise.all([c.next(), d.next()]);
  assert.notEqual(z.code, x.code);
});
test('待合室: 合言葉が同じ人とだけ組む', { timeout: 20000 }, async () => {
  const ready = c => new Promise(r => { c.ws.onopen = r; }), w = s => '/api/match?word=' + encodeURIComponent(s);
  const any = open('/api/match'); await ready(any);
  const other = open(w('もも')); await ready(other);
  const a = open(w('いちご1231')); await ready(a);
  const b = open(w(' いちご１２３１ ')), [x, y] = await Promise.all([a.next(), b.next()]);
  assert.equal(x.code, y.code);
  any.ws.close(); other.ws.close();
});
test('待合室: 画面の版が違う人とは組まない', { timeout: 20000 }, async () => {
  const ready = c => new Promise(r => { c.ws.onopen = r; });
  const a = open('/api/match?v=2'); await ready(a);
  const old = open('/api/match'); await ready(old);
  const b = open('/api/match?v=2'), [x, y] = await Promise.all([a.next(), b.next()]);
  assert.equal(x.code, y.code);
  old.ws.close();
});
