# つづるフラッペ

英単語を綴ってフラッペを売るブラウザゲーム。Cloudflare Workers 1つで、画面・ふたりの店・ランキングを動かす。

- `public/index.html` ゲーム本体（ビルドなし）
- `src/worker.js` API
  - `/api/match` 待合室（Durable Object）。合言葉つきは合言葉ごとに別の待合室。合言葉なしで10秒だれも来なければ、画面側でバイトロボが相方をする
  - `/api/rooms/:code` ふたりの店の部屋（Durable Object）。WebRTCのシグナリングと、直接つながらない回線での中継
  - `/api/scores` ランキング（Durable ObjectのSQLite）

単語の覚え具合は、端末のlocalStorageだけに残る。

## 動かす

```sh
npm install
npm run dev     # 手元で起動
npm test        # サーバーのテスト
```

## デプロイ

公開先は https://eitan.en-que.com 。`npm run deploy`。Claude Code のクラウド環境からは `npm run deploy:cloud`（理由は `scripts/deploy-cloud.mjs`）。

単語や送り合う状態の形を変えたら、`public/index.html` の `VER` を上げる。古い画面の人と組まなくなる。

## ランキングの手入れ

売上はブラウザの自己申告なので、偽の記録は完全には防げない。困った記録は、Cloudflareのダッシュボードで `eitango` の Durable Objects → `Ranking` → Data Studio を開き、名前 `main` の `scores` から消す。
