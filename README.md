# タンバーガー

英単語のかけらを重ねてバーガーを売るブラウザゲーム。Cloudflare Workers 1つで、画面とランキングを動かす。

- `public/index.html` ゲーム本体（ビルドなし）
- `src/worker.js` API
  - `/api/scores` ランキング（Durable ObjectのSQLite）

単語の覚え具合・貯金・店の段階・おまけは、端末のlocalStorageだけに残る。

店の段階と値段は `SHOPS`、おまけの条件は `COLL`（どちらも `public/index.html`）。店の倍率は売上にかかる。倍率をかける前の額は「ポイント」と呼び、ランキングと自己ベストはこちらで比べる。

## 動かす

```sh
npm install
npm run dev     # 手元で起動
npm test        # サーバーのテスト
```

## デプロイ

公開先は https://eitan.en-que.com 。`npm run deploy`。Claude Code のクラウド環境からは `npm run deploy:cloud`（理由は `scripts/deploy-cloud.mjs`）。

## ランキングの手入れ

ポイントはブラウザの自己申告なので、偽の記録は完全には防げない。困った記録は、Cloudflareのダッシュボードで `eitango` の Durable Objects → `Ranking` → Data Studio を開き、名前 `main` の `scores` から消す。
