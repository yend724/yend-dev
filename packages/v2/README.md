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
- アイコンから新しく作った3D形状を `public/assets/mist/sunameri-volume.bin` に保持する。胴体・曲がった尾・左右のヒレを独立した高精度の距離場で造形し、WebGL2 のボリューム描画で内部まで透ける霧にする。頭部には薄く形を残し、目と口は霧の吸収の差で表現する。胴体と尾は濃淡の異なる層へほどける。
- 尾の付け根と左右のヒレを、それぞれの支点・位相で3D変形させて泳がせる。尾は約6秒周期で約−40〜+63度まで振れ、腹側まで下がる。部位ごとに逆変換して距離場を合成するため、尾の大きな上下動でも同じ尾が二重に残らない。体に沿う柔らかい帯状の流線は少し遅れて追従する。生成画像を貼った平面や、角度別画像の切り替えは使用していない。
- 尾を打つ位置から3Dの後流が生まれ、スナメリが向きを変えたあともその場に残って散る。背景には速度・圧力・渦度を計算する独立した2D流体を重ね、尾とマウスの移動で濃淡が流れる。文字の周りは暗く保つ。
- 各セクションの実際の位置を計測して経路を補間する。画像の読み込みや画面サイズ変更で高さが変わっても経路を更新する。
- スクロールを止めるとその場で小さく泳ぎ続ける。画面右下の小さな停止／再生アイコンで姿勢と時間を固定できる。`prefers-reduced-motion` では最初から静止し、スクロールによる変形も停止する。
- 非表示タブでは描画を停止。スマホは流線の数とピクセル比を減らし、縦画面に合わせて位置と大きさを変える。遅い GPU では実測フレーム時間に応じて霧のボリューム描画の解像度を下げる。細い3D流線は霧より高い解像度で描画し、HTML の文字は常に鮮明に保つ。停止時はボリュームも通常の解像度で描画する。
- 浮動小数点の描画先に対応しない GPU では背景流体のみを省略する。WebGL・3D形状の読み込みが失敗してもプロフィール画像と全掲載内容を表示する。JavaScript 無効時も作品とリンクが読める。

## 3D形状の再生成

`packages/v2` で `node scripts/generate-mist-volume.mjs` を実行する。追加パッケージは不要。96 × 80 × 128 の RGBA16F データ（胴体・尾・片側のヒレの距離場と、顔の吸収量）を決定的に再生成する。生成後に各部位の内部と符号・値域を検証する。展開後は7.5MiB、配信する `.bin.gz` は約1MiB。`DecompressionStream` 非対応時は同梱の `.bin` を読む。生成画像はデザイン確認用にのみ保存し、実行時には読み込まない。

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
  scene/create-scene.ts                3D経路、描画のライフサイクル
  scene/shaders.ts                     霧のボリューム描画と柔らかい流線
  scene/motion.ts                      尾・ヒレの関節変形、後流の発生位置
  scene/fluid.ts                       背景の速度・圧力・濃淡の流体計算
  scene/wake.ts                        尾の振り下ろしで生じる3Dの後流
  scene/volume.ts                      距離場とノイズの3Dテクスチャ
  scene/trails.ts                      体に沿う霧の流線
  styles/base.css                     トップページの基礎スタイル
```

`app → features → shared` の依存方向を維持する。作品データは `shared/config` 経由で参照し、他の feature は import しない。

旧海中デモ `/demo/` とモデル一覧 `/objects/` は引き続き利用できる。旧デモの実装は `features/ocean-demo`、旧試作シーンは `features/ocean-environment` に残している。

## デザインとフォント

[完成デザインと実装画面](../../docs/reviews/v2-mist/README.md)を参照。英字は Inter Variable を同梱して外部フォント通信を不要にしている。ライセンスは `public/assets/fonts/inter/OFL.txt`（SIL Open Font License）。
