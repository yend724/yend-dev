# v2 実装画面

`packages/v2/out` の本番ビルドを Chromium で表示して撮影した画面。デザイン生成画像は含まない。PC は 1440 × 900、スマホは 390 × 844 のタッチ画面をエミュレーションした。背景は撮影直前にページ内のボタンで停止している。

| セクション     | PC                        | スマホ                    |
| -------------- | ------------------------- | ------------------------- |
| トップ         | [画像](pc-home.png)       | [画像](sp-home.png)       |
| Web apps       | [画像](pc-works.png)      | [画像](sp-works.png)      |
| Libraries      | [画像](pc-libraries.png)  | [画像](sp-libraries.png)  |
| Playground     | [画像](pc-playground.png) | [画像](sp-playground.png) |
| Qualifications | [画像](pc-about.png)      | [画像](sp-about.png)      |

## 確認

- ESLint、Prettier、TypeScript、Next.js の静的ビルド。
- 作品7件、ライブラリ2件、実験3件、資格2件、ソーシャル8件を保持。「個人ブログ」はソーシャルに移動。
- 非公開アプリに GitHub リンクを表示しない。
- PC・スマホで全セクションをスクロールし、横方向のはみ出しがないことを確認。
- 停止時の連続スクリーンショットは一致し、再生するとフレームが変化。
- `prefers-reduced-motion` の初期静止、タブキーとスキップリンク、JavaScript 無効、WebGL 不可、WebGL コンテキスト消失時の表示。
- JavaScript 例外、シェーダーのコンパイルエラー、ハイドレーションエラーなし。

## 撮影環境の制限

一部の外部 OG 画像はクラウドの接続先制限で取得できず、実装の画像エラー処理によって省略されている。おやこピットの OG は同じ公開 URL のレスポンスを、環境の証明書を検証する curl で取得し、撮影ブラウザにそのまま返した。画像を代替・生成していない。アプリのソースには元の OG URL が入り、通常の閲覧時はブラウザが直接取得する。

WebGL は Chromium の SwiftShader で確認。スマホ実機の GPU 性能測定は行っていない。
