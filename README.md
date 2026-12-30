# Marp CSL Citations

VS CodeでMarpのスライドを書くとき、`[@citekey]` の引用をCSLスタイルで整形してプレビューに表示し、参考文献スライドを自動で作る機能拡張です。スタイルは、Zoteroに入れたものを使います。和文と欧文が混在する文献目録のための[和欧混在スタイル集](https://github.com/kotobuki/csl-ja-mixed)のうち、シカゴ著者年方式とAPA 7に対応しています。

このREADMEの文献は架空のものです。

## 必要なもの

- VS Code 1.101以降と、機能拡張 [Marp for VS Code](https://marketplace.visualstudio.com/items?itemName=marp-team.marp-vscode)
- Zoteroと [Better BibTeX](https://retorque.re/zotero-better-bibtex/)
- Zoteroに入れた[和欧混在スタイル集](https://github.com/kotobuki/csl-ja-mixed/releases/latest)のスタイル。`.csl` ファイルをダウンロードし、Zoteroの「設定」→「引用」で追加します。**この機能拡張にスタイルは含まれていません**
- 文献を選んで入力する機能拡張 [Citation Picker for Zotero](https://marketplace.visualstudio.com/items?itemName=mblode.zotero)。`settings.json` に次の設定を加えます

```json
"zotero-citation-picker.port": "http://127.0.0.1:23119/better-bibtex/cayw?format=pandoc&brackets=1"
```

## インストール

1. このリポジトリのReleasesから、最新の `.vsix` ファイルをダウンロードします。
2. VS Codeの拡張機能ビューの右上の「…」から「VSIXからのインストール」を選び、ダウンロードしたファイルを選びます。

## 使い方

1. Zoteroを起動し、Marpの原稿（`marp: true`）を**フォルダーごと**開きます。フォルダーは「信頼」してください。
2. Citation Pickerで引用を入れます。`[@alba2021, {p. 45}]` のように入力され、プレビューには（アルバ［2018］2021, 45）と表示されます。
3. 引用した文献のデータは、原稿と同じフォルダーの `references.json` に自動で取り込まれます。
4. コマンドパレットから「Marp引用: 参考文献スライドを更新」を実行します。
5. 「Marp引用: 書き出し用のマークダウンファイルを作成する」を実行すると、引用を整形した `原稿名-cited.md` ができて開きます。
6. `原稿名-cited.md` を開いたまま、Marp for VS Codeの「Export Slide Deck...」でPDF、PowerPoint、HTMLなどに書き出します。**元の原稿から書き出すと、キーのまま出力されます。**

| コマンド | すること |
|---|---|
| Marp引用: 参考文献スライドを更新 | 引用した文献の目録を作り、テーマを当てた実際の高さで分割する |
| Marp引用: 書き出し用のマークダウンファイルを作成する | 引用の漏れと目録の古さを確かめてから、`原稿名-cited.md` を作る |
| Marp引用: 文献データをZoteroから取り直す | `references.json` の全件をZoteroの最新の内容にし、目録の更新が必要な原稿を知らせる |

## 引用スタイルを原稿ごとに指定する

原稿の先頭の設定に `csl:` を加えます。

```yaml
---
marp: true
csl: apa-ja-mixed
---
```

| 書き方 | 使われるスタイル |
|---|---|
| `apa-ja-mixed` | **基本の書き方。** Zoteroに入れたスタイル（`~/Zotero/styles` の `apa-ja-mixed.csl`） |
| `./apa-ja-mixed.csl` | 原稿と同じフォルダーのファイル。過去の講義の書式を変えたくないときなど、版を固定する場合に使う |

和欧混在スタイル集では、次の名前を使えます。

| 名前 | 方式 | 目録の並び |
|---|---|---|
| `chicago-author-date-ja-mixed-ja-first` | シカゴ著者年方式 | 和文が先 |
| `chicago-author-date-ja-mixed-western-first` | シカゴ著者年方式 | 欧文が先 |
| `apa-ja-mixed` | APA 7 | 和文と欧文を混ぜてアルファベット順 |

- 指定がなければ、設定の `marpCitations.style`（初期値は `chicago-author-date-ja-mixed-ja-first`）を使います。
- 使っているスタイルの名前、場所、更新日は、ステータスバーに出ます。マウスを重ねると、ファイルの場所も分かります。
- 名前だけを書いたときは、原稿のフォルダーに同じ名前のファイルがあっても使いません。
- Zoteroのデータの保存場所を変えている場合は、設定の `marpCitations.zoteroStyles` に、その中の `styles` フォルダーを指定してください。
- ほかの著者年方式や番号方式のスタイルも使えます。
- 目録の見出しは、シカゴ著者年方式では「和文文献」と「欧文文献」に分かれ、それ以外では「参考文献」の1つになります。
- スタイルを変えたり更新したりしたら、参考文献スライドを更新してください。
- 注方式（脚注方式）のスタイルには対応していません。

## Zoteroでの変更を反映する

`references.json` は、同じフォルダーの原稿で共有します。

- 「参考文献スライドを更新」と「書き出し用のマークダウンファイルを作成する」は、その原稿で引用した文献を、毎回Zoteroから取り直します。
- 「文献データをZoteroから取り直す」は、`references.json` の全件を取り直します。ほかの原稿の目録が古くなった場合は、そのファイル名を知らせます。スライドは自動では書き換えないので、それぞれの原稿を開いて「参考文献スライドを更新」を実行してください。
- Zoteroを起動していないときは、保存済みのデータを使います。まだ取り込んでいない文献だけが、エラーになります。
- スタイルは `~/Zotero/styles` のファイルを直接読むので、Zoteroを起動していなくても使えます。ステータスバーの「Zotero」は、スタイルの置き場所を示すもので、接続の状態ではありません。

## 引用の書き方

| 書き方 | 出力 |
|---|---|
| `[@aoki2020, {p. 10-20}]` | （青木 2020, 10–20） |
| `[@aoki2020, {ch. 3}]` | （青木 2020, 第3章） |
| `[@doe2023; @aoki2020, {p. 10}]` | （Doe 2023; 青木 2020, 10） |
| `[-@aoki2020, {p. 10}]` | （2020, 10） |
| `[関連する記述として @aoki2020, {p. 25-26}]` | （関連する記述として青木 2020, 25–26） |

- `<sup>＊</sup>` などのタグは、角括弧の外に置きます。
- 発表者ノート（`<!-- -->`）とコードの中の引用は、整形せず、目録にも載せません。
- 本文で引用しない文献を目録に載せるには、原稿の先頭の設定に `nocite: "@aoki2020, @doe2023"` のように書きます。引用符は省けません。

## 参考文献スライド

- 目録のスライドには `<!-- _class: bibliography citations-auto -->` が付きます。更新のたびに**このスライドだけ**が作り直されるので、直接編集しないでください。手書きの目録は変更しません。
- 初回は原稿の最後に追加します。別の位置に移すと、次からはその位置で更新します。
- 見た目は、テーマの `section.bibliography` で調整できます。

## 整形済みの原稿（`原稿名-cited.md`）

- 元の原稿を直したら、書き出す前に作り直してください。
- 手直ししてもかまいません。手直しした後で作り直すときは、上書きする前に確認します。

## 和文の文献の入力

Zoteroへの入力は、[和欧混在スタイル集のルール](https://github.com/kotobuki/csl-ja-mixed#入力のルール)に従います。Googleドキュメントなどでも、同じ入力のまま使えます。

| 著者 | 言語（Language） | その他（Extra） |
|---|---|---|
| 漢字 | `ja` | `name-kana: あおき はなこ` |
| カナ | `jpn` | `name-kana: アルバ，マリア` |

APAで使う和文の文献には、`name-latin: Aoki, Hanako`（ローマ字の読み）も必要です。訳書の書き方は、上のリンク先を見てください。

## エラーと警告

「問題」パネルに次の内容が出ます。

- 文献データがないキー（プレビューでは ⚠ が付きます）
- 読み取れない書き方の引用
- 本文の引用と一致していない参考文献スライド
- 見つからない引用スタイル
- 言語欄が `ja` でも `jpn` でもない日本語文献
- 並べ替えに必要な読みがない和文の文献、姓と名がつながって出るカナの著者（スタイルに応じて判定）

検出できないのは、Zoteroに登録した書誌そのものの誤りと、ページ番号の誤りです。

## 設定

| 設定 | 初期値 | 内容 |
|---|---|---|
| `marpCitations.style` | `chicago-author-date-ja-mixed-ja-first` | 原稿に `csl:` がないときのスタイル |
| `marpCitations.zoteroStyles` | （空） | Zoteroのスタイルのフォルダー。空なら `~/Zotero/styles` |
| `marpCitations.references` | `references.json` | 文献データのファイル |
| `marpCitations.headingJa` / `headingWestern` | 和文文献 / 欧文文献 | 目録の見出し |
| `marpCitations.headingAll` | 参考文献 | 和文と欧文を分けない目録の見出し |
| `marpCitations.itemsPerSlide` | `0` | 1枚あたりの件数。0なら高さから自動で分割 |

## 限界

- 挿入済みの引用を、Zoteroのダイアログで開き直して編集することはできません。
- 原稿の画面ではキーのまま表示されます。整形後の表示はプレビューで確かめます。
- Zoteroのマイライブラリの文献だけを取り込みます。グループライブラリには対応していません。
- 書き出すファイル名の候補は `原稿名-cited.pdf` のようになります。

## 動作確認

- 0.4.0は、自動テストと、code-server 4.151.0（VS Code 1.151.0）とMarp for VS Code 3.6.1での操作で確かめました。Zoteroの応答は試験用サーバーで代用しました。
- 実際のデスクトップ版VS CodeとZoteroでは、0.4.0で、`csl:` がないときのスタイル、APAの引用と目録、言語欄が `jpn` の訳書のAPAでの出力、`./` で指定したファイル、Zoteroを起動していないときの表示を確認しました。

## 開発

Node.js 22以降を使います。

```sh
npm ci
npm test
npm run package    # .vsix を作る
```

| 場所 | 内容 |
|---|---|
| `src/core.js` | 引用の解釈、整形、目録の生成（VS Codeに依存しない） |
| `src/extension.js` | VS Codeとの接続、コマンド、「問題」パネル |
| `src/zotero.js` | Better BibTeXからの文献データの取得 |
| `src/paginate.js` | 目録の高さの測定と分割 |
| `assets/` | 同梱するロケール（「第3章」などの語を定めるファイル） |
| `test/` | テスト、架空の文献データ、テスト用のCSLスタイル |

変更の履歴は [CHANGELOG.md](CHANGELOG.md) にあります。

## ライセンス

プログラムは [AGPL-3.0-or-later](LICENSE) です。引用エンジンciteproc-jsを含むため、その条件に合わせました。同梱のロケールはCC BY-SA 3.0です。詳しくは [NOTICE.md](NOTICE.md) を見てください。

プログラム、テスト、このREADMEの作成には、AnthropicのClaudeを使用しました。
