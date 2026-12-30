# ライセンスと出典

## プログラム

Copyright (C) 2026 Shigeru Kobayashi

AGPL-3.0-or-later。全文は `LICENSE` にあります。

## 同梱しているデータ（CC BY-SA 3.0）

https://creativecommons.org/licenses/by-sa/3.0/

- `assets/locales-*.xml`：CSLプロジェクトのロケール（無改変）。作成者は各ファイルにあります

次のファイルはテスト用で、`.vsix` には含まれません。

- `test/fixtures/styles/*-ja-mixed*.csl`：[和欧混在スタイル集](https://github.com/kotobuki/csl-ja-mixed) v0.1.1。CSLプロジェクトのスタイルを Shigeru Kobayashi が改変した非公式版。元の作成者は各ファイルにあります
- `test/fixtures/styles/` のほかのファイル：CSLプロジェクトのスタイル（無改変）。作成者は各ファイルにあります

## `.vsix` に含まれるソフトウェア

- citeproc-js（Copyright (c) 2009-2019 Frank Bennett）：CPAL 1.0以降またはAGPL 3.0以降。ここではAGPLを選んでいます
- @marp-team/marp-core、js-yaml など：それぞれのライセンス

全文は、ビルド時に作られる `dist/THIRD_PARTY_LICENSES.txt` にあります。
