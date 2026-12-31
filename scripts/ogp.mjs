// public/ogp.png（SNSに貼ったときの画像）を、ゲームの絵をそのまま使って作る。`node scripts/ogp.mjs`
// Playwright が必要（Claude Code のクラウド環境には入っている）。変えたら public/index.html の ogp.png?v= を上げる
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const FONT = 'node_modules/@fontsource/', BASE = 'http://ogp.local/';
const html = readFileSync('public/index.html', 'utf8').replace('</head>', `<link rel="stylesheet" href="/dela-gothic-one/index.css"><link rel="stylesheet" href="/m-plus-rounded-1c/800.css"></head>`)
  .replace('\n}\n</script>', `
window.ogp = async () => {
  await Promise.all([document.fonts.load('40px "Dela Gothic One"', 'タンバーガー英単語を重ねて売る！秒¥0123456789'), document.fonts.load('800 40px "M PLUS Rounded 1c"', '朝食breakfast')]);
  G = null; const w = 1200, h = 630, e = document.createElement('canvas'); e.id = 'ogp'; document.body.append(e);
  cv.width = w; cv.height = h; c.setTransform(1, 0, 0, 1, 0, 0); c.textBaseline = 'alphabetic';
  let s = 11; const rnd = (a, b) => a + (s = s * 16807 % 2147483647) / 2147483647 * (b - a), X = 880, Y = 520;
  c.fillStyle = '#da291c'; c.fillRect(0, 0, w, h);
  for (let k = 0; k < 24; k += 2) { c.fillStyle = '#ffb81c55'; c.beginPath(); c.moveTo(X, 330); c.arc(X, 330, 1300, k / 24 * 6.283, (k + 1) / 24 * 6.283); c.fill(); }
  const money = (n, r0, r1, a0, a1) => { for (let i = 0; i < n; i++) { const a = rnd(0, 6.283), d = rnd(a0, a1), x = X + Math.cos(a) * d * 1.15, y = 300 + Math.sin(a) * d * .8, r = rnd(r0, r1); if (x < 640 && y > 90 && y < 500) continue; i % 2 ? billArt(x, y, r * 1.35, rnd(0, 6), rnd(-.7, .7)) : coinArt(x, y, r, rnd(-.6, .6)); } };
  money(80, 13, 24, 210, 480);
  animal(675, 440, 74, 0, 'happy', 1); animal(1105, 440, 74, 1, 'happy', 0);
  c.fillStyle = '#9c1a10'; c.fillRect(0, Y, w, h - Y); c.fillStyle = '#ffc72c'; c.fillRect(0, Y, w, 12);
  for (let k = 0; k < 46; k++) { const x = 600 + (k * .618034 % 1) * 620, y = Y - 2 - (k / 23 | 0) * 9; k % 8 === 3 ? billArt(x, y - 6, 26, 0, rnd(-.25, .25)) : (el(x, y, 17, 7.5), c.fillStyle = '#ffc21a', c.fill(), c.lineWidth = 2.2, c.strokeStyle = '#8a5200', c.stroke()); }
  burger(X + 8, Y + 6, 330, ['patty', 'cheese', 'lettuce', 'tomato'], 4, true);
  big('タンバーガー', 316, 218, 96, '#ffffff', 560); big('英単語を重ねて売る！', 316, 300, 46, '#ffd84a', 560);
  c.textBaseline = 'middle'; c.textAlign = 'center';
  const tile = (x, y, a, b, f, d, tx, t) => { c.fillStyle = d; rr(x, y + 8, a, b, 22); c.fill(); c.fillStyle = f; rr(x, y, a, b, 22); c.fill(); c.fillStyle = tx; c.font = '800 54px ' + TXT; c.fillText(t, x + a / 2, y + b / 2 + 3); };
  tile(66, 356, 160, 104, '#ffffff', '#7a1209', '#3a1a10', '朝食'); tile(250, 356, 178, 104, '#ffc72c', '#7a1209', '#3a1a10', 'break'); tile(440, 356, 134, 104, '#ffc72c', '#7a1209', '#3a1a10', 'fast');
  c.textBaseline = 'alphabetic'; big('90秒のお店ゲーム', 316, 590, 40, '#ffffff', 560);
  return cv.toDataURL('image/png');
};
}
</script>`);
const b = await chromium.launch(), p = await b.newPage();
await p.route('**/*', r => {
  const u = r.request().url();
  if (u === BASE) return r.fulfill({ contentType: 'text/html', body: html });
  if (u.startsWith(BASE) && /\.(css|woff2)$/.test(u)) return r.fulfill({ path: FONT + new URL(u).pathname.slice(1) });
  r.abort();
});
await p.goto(BASE);
const { writeFileSync } = await import('node:fs');
writeFileSync('public/ogp.png', Buffer.from((await p.evaluate(() => ogp())).split(',')[1], 'base64'));
await b.close();
