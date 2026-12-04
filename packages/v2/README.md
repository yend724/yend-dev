# YEND.DEV v2

モノクロの霧の中をスナメリが案内するポートフォリオ。通常の縦スクロールで Web apps → Libraries → Playground → Qualifications を読み進める。スナメリはセクション間を泳ぎ、尾から霧にほどけながら正面・背中・後ろ姿へ向きを変える。掲載内容は HTML、背景だけを Three.js / GLSL で描画する。

## 起動・検証

Node.js 22.13 以降と pnpm を使用する。リポジトリルートで実行する。

```sh
pnpm install --frozen-lockfile
pnpm --filter @yend.dev/v2 dev
pnpm --filter @yend.dev/v2 lint
pnpm --filter @yend.dev/v2 typecheck
pnpm --filter @yend.dev/v2 build
pnpm --filter @yend.dev/v2 start
```

Next.js App Router の静的エクスポート構成。ビルド結果は `packages/v2/out/` に出力され、静的サーバーで配信できる。画像の最適化サーバーや実行時 API は不要。

## 表示と動き

- 冒頭は `100svh`。ページ送りやスクロールの乗っ取りは行わず、ホイール・タッチ・キーボードで通常どおり読む。
- 既存の `public/models/sunameri.glb` に遊泳変形とノイズによる透過を適用。表面からサンプリングした霧粒子と同じ変形を共有し、顔にも霧を重ねる。目と口はかすかに残す。
- 各セクションの実際の位置を計測して経路を補間する。画像の読み込みや画面サイズ変更で高さが変わっても経路を更新する。
- スクロールを止めるとその場で小さく泳ぎ続ける。画面右下の「動きを止める」で姿勢と時間を固定できる。`prefers-reduced-motion` では最初から静止し、スクロールによる変形も停止する。
- 非表示タブでは描画を停止。スマホは霧粒子数とピクセル比を減らし、縦画面に合わせて位置と大きさを変える。
- WebGL・モデル読み込みが失敗してもプロフィール画像と全掲載内容を表示する。JavaScript 無効時も作品とリンクが読める。

## 掲載データ

`packages/resources` の作品・資格・ソーシャルを使用する。v2 では `YEND WRITING` を作品一覧から外し、「個人ブログ」としてソーシャルに並べる。v1 のデータには変更を加えない。

サムネイルは既存の `thumbnail` URL を直接使用し、CSS でモノクロ表示する。外部画像の取得に失敗した場合は画像だけを省略し、作品名・説明・リンクを表示する。非公開リポジトリの GitHub リンクは追加しない。

## 構成

```text
src/app/page.tsx                        トップページ
src/features/mist-portfolio/
  ui/portfolio.tsx                      HTML の掲載内容（Server Component）
  ui/portfolio.module.css               PC・スマホのレイアウト
  ui/stage.tsx                         遅延読込、動きの停止、フォールバック
  ui/thumbnail.tsx                     OG 画像、取得失敗時の処理
  scene/create-scene.ts                経路、モデル、粒子、描画のライフサイクル
  scene/shaders.ts                     遊泳、表面のゆらぎ、霧
  scene/avatar-details.json            既存モデル上の目と口の座標
  styles/base.css                     トップページの基礎スタイル
```

`app → features → shared` の依存方向を維持する。作品データは `shared/config` 経由で参照し、他の feature は import しない。

旧海中デモ `/demo/` とモデル一覧 `/objects/` は引き続き利用できる。旧デモの実装は `features/ocean-demo`、旧試作シーンは `features/ocean-environment` に残している。
