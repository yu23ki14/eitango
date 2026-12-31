import { DurableObject } from 'cloudflare:workers';

const ROOM_TTL = 60 * 60 * 1000;
const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

export default {
  async fetch(req, env) {
    const url = new URL(req.url), origin = req.headers.get('origin');
    if (origin && origin !== url.origin) return json({ error: 'origin' }, 403);

    const room = url.pathname.match(/^\/api\/rooms\/([A-HJ-NP-Z2-9]{6})$/);
    if (room) {
      if (req.headers.get('upgrade') !== 'websocket') return json({ error: 'websocket' }, 426);
      if (await limited(req, env)) return json({ error: 'busy' }, 429);
      return env.ROOM.get(env.ROOM.idFromName(room[1])).fetch(req);
    }
    if (url.pathname === '/api/match') {
      if (req.headers.get('upgrade') !== 'websocket') return json({ error: 'websocket' }, 426);
      if (await limited(req, env)) return json({ error: 'busy' }, 429);
      // 合言葉つきは、合言葉ごとに別の待合室。だれかと、は全員が同じ待合室
      const word = cleanName(url.searchParams.get('word')).toLowerCase();
      return env.LOBBY.get(env.LOBBY.idFromName(word ? 'word:' + word : 'main')).fetch(req);
    }
    if (url.pathname === '/api/scores') return scores(req, env);
    return json({ error: 'not_found' }, 404);
  },
};

const limited = async (req, env) =>
  !(await env.LIMIT.limit({ key: req.headers.get('cf-connecting-ip') || 'local' })).success;

/* ---- ランキング ---- */
async function idOf(req) {
  const token = (req.headers.get('authorization') || '').match(/^Bearer ([\w-]{32,64})$/)?.[1];
  if (!token) return null;
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  return [...h.slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const cleanName = (v, max = 12) => typeof v === 'string'
  ? [...v.normalize('NFKC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim() : '';

const KINDS = ['rank', 'pairs'], MAX = 1_000_000; // rank はひとりの店、pairs はふたりの店
async function scores(req, env) {
  const board = env.RANKING.get(env.RANKING.idFromName('main'));
  if (req.method === 'GET') return json(await board.top());
  if (req.method !== 'PUT') return json({ error: 'method' }, 405);
  if (await limited(req, env)) return json({ error: 'busy' }, 429);
  const id = await idOf(req);
  if (!id) return json({ error: 'token' }, 401);
  const b = await req.json().catch(() => null), kind = b?.k, name = cleanName(b?.n, 24), y = b?.y, mid = b?.mid ?? '';
  if (!KINDS.includes(kind)) return json({ error: 'kind' }, 400);
  if (!name) return json({ error: 'name' }, 400);
  if (!Number.isSafeInteger(y) || y <= 0 || y > MAX || y % 10) return json({ error: 'score' }, 400);
  if (typeof mid !== 'string' || !/^[\w-]{0,40}$/.test(mid)) return json({ error: 'mid' }, 400);
  await board.record(kind, id, name, y, mid);
  return json({ id });
}

export class Ranking extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    // id は端末ごとの秘密トークンのハッシュ。mid は同じ試合の2人ぶんの記録を1行にまとめるための番号
    this.sql.exec(`CREATE TABLE IF NOT EXISTS scores (kind TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, best INTEGER NOT NULL, mid TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (kind, id));
      CREATE INDEX IF NOT EXISTS scores_best ON scores (kind, best DESC, at)`);
  }
  top() {
    return Object.fromEntries(KINDS.map(k => [k, this.sql.exec('SELECT id, name AS n, best AS y, mid FROM scores WHERE kind = ? ORDER BY best DESC, at LIMIT 100', k).toArray()]));
  }
  record(kind, id, name, best, mid) { // 名前はいつでも変わる。売上は自己ベストだけ残す
    this.sql.exec(`INSERT INTO scores (kind, id, name, best, mid, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
      ON CONFLICT (kind, id) DO UPDATE SET name = ?3, mid = CASE WHEN ?4 > best THEN ?5 ELSE mid END,
        at = CASE WHEN ?4 > best THEN ?6 ELSE at END, best = MAX(best, ?4)`, kind, id, name, best, mid, Date.now());
  }
}

/* ---- 待合室。2人そろったら同じ部屋の番号を渡して送り出す ---- */
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', STALE = 25000; // 画面側は10秒ごとに ping を送る
export class Lobby extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  async fetch(req) {
    const v = new URL(req.url).searchParams.get('v')?.slice(0, 8) || ''; // 画面の版。違う版どうしは単語や決まりが合わない
    const { 0: client, 1: server } = new WebSocketPair(), other = this.oldest(v);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ at: Date.now(), v });
    if (other) {
      const code = [...crypto.getRandomValues(new Uint8Array(6))].map(b => ALPHA[b % 32]).join('');
      for (const [ws, role] of [[other, 'host'], [server, 'guest']]) {
        ws.serializeAttachment({ gone: true });
        ws.send(JSON.stringify({ t: 'match', code, role }));
        ws.close(1000);
      }
    }
    return new Response(null, { status: 101, webSocket: client });
  }
  oldest(v) { // いちばん長く待っている人。返事の途絶えた人は外す
    let best = null, since = Infinity;
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      if (ws.readyState !== 1 || !a || a.gone) continue;
      const seen = Math.max(a.at, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() || 0);
      if (Date.now() - seen > STALE) { ws.serializeAttachment({ gone: true }); ws.close(4000, 'stale'); }
      else if (a.at < since && (a.v || '') === v) { since = a.at; best = ws; }
    }
    return best;
  }
  webSocketMessage() {}
  webSocketClose(ws) { ws.serializeAttachment({ gone: true }); try { ws.close(1000); } catch {} }
}

/* ---- ふたりの店の部屋。2人の間でメッセージをそのまま渡すだけ。
   WebRTCのシグナリングと、直接つながるまで（つながらないとき）の店の状態の中継を兼ねる ---- */
export class Room extends DurableObject {
  async fetch(req) {
    const q = new URL(req.url).searchParams, role = q.get('role') === 'host' ? 'host' : 'guest', key = q.get('key') || '';
    const { 0: client, 1: server } = new WebSocketPair();
    const refuse = (code, why) => { server.accept(); server.close(code, why); return new Response(null, { status: 101, webSocket: client }); };
    if (!/^[\w-]{16,64}$/.test(key)) return refuse(4400, 'key');

    const owner = await this.ctx.storage.get('host');
    if (role === 'host') {
      if (owner && owner !== key) return refuse(4409, 'taken');
      if (!owner) { await this.ctx.storage.put('host', key); await this.ctx.storage.setAlarm(Date.now() + ROOM_TTL); }
    } else if (!owner) return refuse(4404, 'no room');

    // 同じ人のつなぎ直しは古いほうを置き換える。別の人が入っていれば満員
    const old = this.live(role);
    if (old.some(ws => ws.deserializeAttachment().key !== key)) return refuse(4409, 'full');
    for (const ws of old) { ws.serializeAttachment({ role, key, gone: true }); ws.close(4000, 'replaced'); }

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ role, key });
    this.tellPeers();
    return new Response(null, { status: 101, webSocket: client });
  }
  live(role) {
    return this.ctx.getWebSockets().filter(ws => {
      const a = ws.deserializeAttachment();
      return ws.readyState === 1 && a && !a.gone && (!role || a.role === role);
    });
  }
  tellPeers() {
    for (const ws of this.live()) {
      const other = ws.deserializeAttachment().role === 'host' ? 'guest' : 'host';
      ws.send(JSON.stringify({ t: 'peer', on: this.live(other).length > 0 }));
    }
  }
  webSocketMessage(ws, msg) {
    if (typeof msg !== 'string' || msg.length > 20000) return ws.close(1009, 'too big');
    const a = ws.deserializeAttachment();
    if (a.gone) return;
    for (const o of this.live(a.role === 'host' ? 'guest' : 'host')) o.send(msg);
  }
  webSocketClose(ws) { this.leave(ws); }
  webSocketError(ws) { this.leave(ws); }
  leave(ws) {
    const a = ws.deserializeAttachment();
    if (a.gone) return;
    ws.serializeAttachment({ ...a, gone: true });
    try { ws.close(1000); } catch {}
    this.tellPeers();
  }
  async alarm() { // 使われている間は延長し、空になったら片付ける
    if (this.live().length === 2) return this.ctx.storage.setAlarm(Date.now() + ROOM_TTL);
    for (const ws of this.live()) ws.close(4404, 'expired');
    await this.ctx.storage.deleteAll();
  }
}
