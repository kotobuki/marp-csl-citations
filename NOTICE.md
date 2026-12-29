# ライセンスと出典

## プログラム

Copyright (C) 2026 Shigeru Kobayashi

AGPL-3.0-or-later。全文は `LICENSE` にあります。

## 同梱しているデータ（CC BY-SA 3.0）

https://creativecommons.org/licenses/by-sa/3.0/

- `assets/chicago-author-date-ja-mixed-*.csl`：Chicago Manual of Style 18th edition (author-date) に和文の書式を加えた非公式の改変版。元の作成者は Andrew Dunning（CSLプロジェクト）、改変は Shigeru Kobayashi。変更点は各ファイルの `summary` にあります
- `assets/locales-*.xml`：CSLプロジェクトのロケール（無改変）。作成者は各ファイルにあります

次のファイルはテスト用で、`.vsix` には含まれません。

- `test/fixtures/styles/*.csl`：CSLプロジェクトのスタイル（無改変）。作成者は各ファイルにあります

## `.vsix` に含まれるソフトウェア

- citeproc-js（Copyright (c) 2009-2019 Frank Bennett）：CPAL 1.0以降またはAGPL 3.0以降。ここではAGPLを選んでいます
- @marp-team/marp-core、js-yaml など：それぞれのライセンス

全文は、ビルド時に作られる `dist/THIRD_PARTY_LICENSES.txt` にあります。
