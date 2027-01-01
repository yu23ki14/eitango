import { DurableObject } from 'cloudflare:workers';

const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

export default {
  async fetch(req, env) {
    const url = new URL(req.url), origin = req.headers.get('origin');
    if (origin && origin !== url.origin) return json({ error: 'origin' }, 403);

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
const cleanName = (v, max) => typeof v === 'string'
  ? [...v.normalize('NFKC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim() : '';

const MAX = 1_000_000;
async function scores(req, env) {
  const board = env.RANKING.get(env.RANKING.idFromName('main'));
  if (req.method === 'GET') return json({ rank: await board.top() });
  if (req.method !== 'PUT') return json({ error: 'method' }, 405);
  if (await limited(req, env)) return json({ error: 'busy' }, 429);
  const id = await idOf(req);
  if (!id) return json({ error: 'token' }, 401);
  const b = await req.json().catch(() => null), name = cleanName(b?.n, 12), y = b?.y;
  if (!name) return json({ error: 'name' }, 400);
  if (!Number.isSafeInteger(y) || y <= 0 || y > MAX || y % 10) return json({ error: 'score' }, 400);
  await board.record(id, name, y);
  return json({ id });
}

export class Ranking extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    // id は端末ごとの秘密トークンのハッシュ。kind と mid は、2人モードがあったころの列。いまは kind='rank' だけを使う
    this.sql.exec(`CREATE TABLE IF NOT EXISTS scores (kind TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, best INTEGER NOT NULL, mid TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (kind, id));
      CREATE INDEX IF NOT EXISTS scores_best ON scores (kind, best DESC, at)`);
  }
  top() { return this.sql.exec("SELECT id, name AS n, best AS y FROM scores WHERE kind = 'rank' ORDER BY best DESC, at LIMIT 100").toArray(); }
  record(id, name, best) { // 名前はいつでも変わる。ポイントは自己ベストだけ残す
    this.sql.exec(`INSERT INTO scores (kind, id, name, best, mid, at) VALUES ('rank', ?1, ?2, ?3, '', ?4)
      ON CONFLICT (kind, id) DO UPDATE SET name = ?2, at = CASE WHEN ?3 > best THEN ?4 ELSE at END, best = MAX(best, ?3)`, id, name, best, Date.now());
  }
}
