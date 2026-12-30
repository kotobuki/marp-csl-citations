# CLAUDE.md

MarpのスライドでCSLによる引用を使うための、VS Codeの機能拡張。利用者向けの説明は `README.md` にある。動作を変える前に読むこと。

## コマンド

```sh
npm ci
npm test
npm run package    # ビルドして .vsix を作る
```

## 守ること

- **プレビューと書き出し用ファイルで、引用の結果を同じにする。** プレビューは `transformTokens`、書き出しは `resolveSource` で作る。片方を変えたら、もう片方とテストも直す。注方式は `src/notes.js` で、印の割り当て（`plan`）を両方で共有する。
- **手書きの目録に触れない。** 書き換えてよいのは、クラス `citations-auto` の付いたスライドだけ。
- **失敗を黙って通さない。** 整形できない引用、古い目録、読みのない著者は「問題」パネルに出す。
- **`publisher` と `name` を変えない。** 変えると別の拡張として扱われ、古い版と二重に動く。
- **例とテストデータには架空の文献だけを使う。** 講義の原稿や実際の文献データをリポジトリに入れない。手元で試すファイルは `sandbox/` に置く（Gitの対象外）。
- **CSLスタイルを同梱しない。** 名前だけの指定はZotero、`./` で始まる指定は原稿側のファイルとし、黙って別の場所のファイルを使わない。`test/fixtures/styles/` の和欧混在スタイルは別のリポジトリ（csl-ja-mixed）の生成物なので、ここで編集せずに差し替える。
- 動作を変えたら `README.md` と `CHANGELOG.md` も直し、`package.json` の `version` を上げる。

## 仕組みの注意点

- Marp for VS Codeは `md.parse` を置き換え、内部で別のMarpを作る。普通のmarkdown-itプラグインは効かないため、`extendMarkdownIt` で `md.parse` を監視し、結果のトークンを書き換えている。読み込み順に依存しない。
- 原稿の文字列を先に置き換える方法は使えない。Marp for VS Codeは原稿の全文を照合してテーマの場所を決めるので、テーマが外れる。
- Marp for VS Codeの書き出しは別のプロセスで動き、プラグインを渡せない。そのため `原稿名-cited.md` を作る。
- HTMLコメントは発表者ノートになる。目印には `_class` と先頭の設定（`cited-from`、`cited-digest`）を使う。
- Better BibTeXの `item.export` は、見つからないキーが1つでもあると全体が失敗する。
- 和欧混在スタイル集のCSLは、citeproc-jsの拡張機能（言語別のlayoutなど）に依存する。ほかの引用エンジンには替えられない。
