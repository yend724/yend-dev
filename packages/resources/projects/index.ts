import GitHubActionsCronExpressionBuilder from "../images/projects/cron-expression-builder-thumbnail.png";
import BoidsSimulation from "../images/projects/playground-boids-simulation-thumbnail.png";

type Projects = {
  title: string;
  description: string;
};
export type Library = Projects & {
  npm: string;
  github: string;
};
export type WebApp = Projects & {
  app: string;
  github?: string;
  thumbnail?: string;
};
export type Playground = Projects & {
  url: string;
  github?: string;
  thumbnail?: string;
};

export const LIBRARIES: Library[] = [
  {
    title: "LeanMD",
    description: "シンプルなMarkdown Parser",
    npm: "https://www.npmjs.com/package/leanmd",
    github: "https://github.com/yend724/leanmd",
  },
  {
    title: "Vite Plugin Ssinc",
    description: "ViteでSSIライクな`#include`をするためのプラグイン",
    npm: "https://www.npmjs.com/package/vite-plugin-ssinc",
    github: "https://github.com/yend724/vite-plugin-ssinc",
  },
];

export const WEB_APPS: WebApp[] = [
  {
    title: "いったね",
    description:
      "訪れた施設をスタンプで集め、博物館や水族館などの思い出を残して次に行きたい場所を探せるおでかけ帳",
    app: "https://ittane.yend.dev/",
    thumbnail: "https://ittane.yend.dev/og-image.png",
  },
  {
    title: "おやこピット",
    description:
      "授乳室・おむつ替えの場所を地図で探し、自治体の公式データから設備や利用条件を確認できるサービス",
    app: "https://oyakopit.yend.dev/",
    thumbnail: "https://oyakopit.yend.dev/ogp.png",
  },
  {
    title: "YEND WRITING",
    description: "書いたもの置き場",
    app: "https://writing.yend.dev/",
    thumbnail: "https://writing.yend.dev/og.png",
  },
  {
    title: "CSV 2 Markdown Table",
    description: "CSVをMarkdownの表形式に変換するウェブアプリ",
    app: "https://csv-2-markdown-table.yend.dev",
    github: "https://github.com/yend724/csv-2-markdown-table",
    thumbnail: "https://csv-2-markdown-table.yend.dev/og-image.png",
  },
  {
    title: "Shake Snap",
    description: "手ブレ写真が撮れるウェブアプリ",
    app: "https://shake-snap.yend.dev/",
    github: "https://github.com/yend724/shake-snap",
  },
  {
    title: "GitHub Actions Cron Expression Builder",
    description: "GitHub ActionsのCron式を簡単に作成するツール",
    app: "https://cron-expression-builder.yend.dev",
    github: "https://github.com/yend724/cron-expression-builder",
    thumbnail: GitHubActionsCronExpressionBuilder.src,
  },
  {
    title: "ガゾウツナゲール",
    description: "複数の画像を1つにつなげる無料オンラインツール",
    app: "https://gazoutsunage-ru.yend.dev",
    github: "https://github.com/yend724/gazoutsunage-ru",
    thumbnail: "https://gazoutsunage-ru.yend.dev/img/ogp.png",
  },
  {
    title: "Typography Playground",
    description:
      "CSS タイポグラフィプロパティをリアルタイムプレビューで確認できるブラウザベースツール",
    app: "https://yend724.github.io/typography-playground/",
    github: "https://github.com/yend724/typography-playground",
    thumbnail: "https://yend724.github.io/typography-playground/ogp.png",
  },
];

export const PLAYGROUNDS: Playground[] = [
  {
    title: "水面のシミュレーション",
    description: "ブラウザで動く水面シミュレーションのプレイグラウンド",
    url: "https://water-surface-simulation-playground.yend.dev/",
    thumbnail: "https://water-surface-simulation-playground.yend.dev/ogp.png",
  },
  {
    title: "YEND'S SKETCHES",
    description: "フロントエンド表現のスケッチ集",
    url: "https://sketches.yend.dev/",
    thumbnail: "https://sketches.yend.dev/ogp.jpg",
  },
  {
    title: "Boids Simulation",
    description: "Boidsアルゴリズムを用いた簡易シミュレーション",
    url: "https://playground.yend.dev/boids-simulation/",
    github:
      "https://github.com/yend724/yend-playground/tree/main/src/boids-simulation",
    thumbnail: BoidsSimulation.src,
  },
];
