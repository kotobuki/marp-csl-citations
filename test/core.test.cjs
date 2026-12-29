const test = require('node:test'); const assert = require('node:assert/strict'); const fs = require('fs'); const path = require('path')
const { Marp } = require('@marp-team/marp-core')
const core = require('../src/core'); const A = (f) => fs.readFileSync(path.join(__dirname, '../assets', f), 'utf8')
const S = (n) => fs.readFileSync(path.join(__dirname, 'fixtures/styles', `${n}.csl`), 'utf8')
const items = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/refs.json'), 'utf8'))
const make = (s = 'ja-first', it = items) => core.createFormatter({ items: it, style: A(`chicago-author-date-ja-mixed-${s}.csl`), locales: { ja: A('locales-ja-JP.xml'), en: A('locales-en-US.xml') } })
const f = make()
const one = (s) => core.resolveSource(s, f).text
test('ダイアログの出力形式', () => {
  assert.equal(one('[@alba2021, {p. 45}]'), '（アルバ［2018］2021, 45）')
  assert.equal(one('[@aoki2020, {p. 10-20}]'), '（青木 2020, 10–20）')
  assert.equal(one('[@aoki2020, {ch. 3}]'), '（青木 2020, 第3章）')
  assert.equal(one('[@doe2023; @aoki2020, {p. 10}]'), '（Doe 2023; 青木 2020, 10）')
  assert.equal(one('[-@aoki2020, {p. 10}]'), '（2020, 10）')
  assert.equal(one('[@doe2023, {fig. 1.1}]'), '（Doe 2023, fig. 1.1）')
  assert.equal(one('[関連する記述として @aoki2020, {p. 25-26}]'), '（関連する記述として青木 2020, 25–26）')
  assert.equal(one('[see @doe2023, {p. 3}]'), '（see Doe 2023, 3）')
  assert.equal(one('[@doe2023, 45]'), '（Doe 2023, 45）')
  assert.equal(one('[@aoki2020, {p. iii-iv}]'), '（青木 2020, iii–iv）')
})
test('引用でないものに触れない', () => {
  for (const s of ['[a@example.com]', '[@x](https://e.com)', '`[@doe2023]`', '```\n[@doe2023]\n```', '<!-- ノート [@doe2023] -->', '[注]', 'ー `` [@doe2023] `` ー']) assert.equal(one(s), s)
})
test('未登録のキーは残して報告する', () => {
  const r = core.resolveSource('[@doe2023; @none1; @none2] [@doe2023]', f)
  assert.equal(r.text, '[@doe2023; @none1; @none2] （Doe 2023）'); assert.deepEqual(r.missing, ['none1', 'none2'])
})
test('プレビューと書き出しが同じ引用になる', () => {
  const src = '---\nmarp: true\n---\n\n- a [@alba2021, {p. 45}]\n\n> q\n>> [@aoki2020, {p. 8}]\n>>> 注 [@doe2023]\n\n<div class="figure">\n\n![](x.png)\n\n図（[@roe2017]）\n\n</div>\n\n<div>[@yamada2024]</div>\n\n<!-- [@bateson] -->\n\n`[@betaa]`\n'
  const m = () => new Marp({ script: false })
  const a = m(); const toks = core.transformTokens(a.markdown.parse(src, {}), f); const h1 = a.markdown.renderer.render(toks, a.markdown.options, {})
  const b = m(); const h2 = b.markdown.renderer.render(b.markdown.parse(one(src), {}), b.markdown.options, {})
  assert.equal(h1, h2); assert.match(h1, /（Roe 2017）/); assert.match(h1, /（山田 2024）/)
})
const deck = '---\nmarp: true\n---\n\n# A\n\n[@doe2023] [@aoki2020]\n\n---\n\n<!-- _class: bibliography -->\n\n# 手書き\n\n- 残す\n'
const upd = (src) => { const c = core.sourceCitations(src).map((x) => x.items); const { entries } = f.format(c, core.nociteKeys(src)); const g = core.groupEntries(entries, { ja: '和文文献', western: '欧文文献' }).map((x) => ({ title: x.title, pages: [x.entries] })); return { out: core.replaceBibliography(src, core.bibliographySlides(g)), entries } }
test('目録の追加、再実行、更新、手書きの保護', () => {
  const { out, entries } = upd(deck)
  assert.ok(out.includes('- 残す')); assert.equal(entries.length, 2); assert.equal(upd(out).out, out)
  assert.equal(core.bibliographyState(out, entries).stale, false)
  const more = out.replace('[@aoki2020]', '[@roe2017]'); const r = upd(more)
  assert.equal(core.bibliographyState(more, r.entries).stale, true)
  assert.ok(!r.out.includes('青木花子')); assert.ok(r.out.includes('Roe, Richard')); assert.ok(r.out.includes('- 残す')); assert.ok(!r.out.includes('和文文献'))
  const tail = `${out}\n---\n\n# 謝辞\n\nありがとう\n`; const t = upd(tail.replace('[@aoki2020]', '')); assert.match(t.out, /Example Press\.\n\n---\n\n# 謝辞\n\nありがとう\n$/)
  assert.equal(new Marp().render(t.out, { htmlAsArray: true }).html.length, 4)
  assert.equal(upd(out.replace(/\n/g, '\r\n')).out, out.replace(/\n/g, '\r\n'))
})
test('nocite、斜体、記号', () => {
  assert.ok(upd(deck.replace('marp: true', 'marp: true\nnocite: "@roe2017"')).out.includes('Roe, Richard'))
  const odd = [{ id: 'q', type: 'book', language: 'ja', title: '記号*と_と`と[注]', author: [{ family: 'カナ', given: '，メイ' }], 'original-title': 'What Is It?', 'original-author': [{ literal: 'A <B>' }], issued: { 'date-parts': [[2000]] }, publisher: 'R&D' }]
  const md = make('ja-first', odd).format([[{ id: 'q' }]]).entries[0].md
  const html = new Marp().render(`- ${md}`).html
  assert.match(html, /記号\*と_と`と\[注\]/); assert.match(html, /<(em|i)>What Is It\?<\/\1>/); assert.match(html, /A &lt;B&gt;/); assert.match(html, /R&amp;D/)
})
test('補足と、読み取れない引用', () => {
  assert.equal(one('[@aoki2020, {p. 179}：訳文は一部修正]'), '（青木 2020, 179：訳文は一部修正）')
  assert.equal(core.unparsedCitations('[@doe2023, {p. 1<sup>＊</sup>}] [a@example.com] [@doe2023] `[@a <b>]`').length, 1)
})
test('URLの直後の全角文字をリンクに含めない', () => {
  const h = new Marp().render(`- ${core.toMarkdown('X https://e.com/a_b_c。［https://e.com/x］ https://e.com/y.')}`).html
  for (const u of ['a_b_c', 'x', 'y']) assert.ok(h.includes(`href="https://e.com/${u}"`), u)
})
test('入力の注意', () => {
  assert.equal(core.itemWarnings({ language: 'ja', title: 'あ', author: [{ family: '青木' }] }).length, 1)
  assert.equal(core.itemWarnings({ language: '日本語', title: '架空', author: [{ family: 'アルバ' }] }).length, 1)
  assert.equal(core.itemWarnings(items[0]).length, 0)
})

test('name-kana を読みに使う', () => {
  const bk = (id, family, given, note) => ({ id, type: 'book', language: 'ja', title: id, author: [{ family, given }], note, issued: { 'date-parts': [['2022']] } })
  const it = [bk('f', '藤山', '花子', 'name-kana: ふじやま, はなこ'), bk('h', '平田', '次郎', 'name-kana: ひらた, じろう'), bk('y', '米山', '桃', 'Annote: よねやま もも'), bk('a', 'アルバ', '，マリア')]
  assert.deepEqual(make('ja-first', it).format([it.map((i) => ({ id: i.id }))]).entries.map((e) => e.id), ['a', 'h', 'f', 'y'])
  assert.equal(core.itemWarnings(it[0]).length, 0)
})
test('整形済みの原稿の印', () => {
  for (const src of [deck, deck.replace(/\n/g, '\r\n')]) {
    const s = core.stamp(src, 'a "b".md')
    assert.deepEqual(core.generatedState(s), { from: 'a "b".md', edited: false })
    assert.equal(core.generatedState(`${s}x`).edited, true)
  }
  assert.equal(core.generatedState(deck), null)
  assert.equal(new Marp().render(core.stamp(deck, 'a.md'), { htmlAsArray: true }).html.length, 2)
})
test('番号・上付き・混在するスタイル', () => {
  const g = (n) => core.createFormatter({ items, style: S(n), locales: { ja: A('locales-ja-JP.xml'), en: A('locales-en-US.xml') } })
  const src = '---\nmarp: true\n---\n\nX[@doe2023] (a) [@aoki2020, {p. 3}] [@doe2023; @roe2017]\n'
  for (const n of ['ieee', 'nature', 'apa']) {
    const f2 = g(n); const m = new Marp({ script: false }); const out = core.resolveSource(src, f2).text
    const toks = core.transformTokens(m.markdown.parse(src, {}), f2); const h1 = m.markdown.renderer.render(toks, m.markdown.options, {})
    const h2 = m.markdown.renderer.render(m.markdown.parse(out, {}), m.markdown.options, {})
    assert.equal(h1, h2)
  }
  assert.ok(core.styleInfo(S('ieee')).numeric); assert.ok(core.styleInfo('<style xmlns="http://purl.org/net/xbiblio/csl" class="note" version="1.0"><citation/></style>').note)
  const e = [{ ja: true, md: '1' }, { ja: false, md: '2' }, { ja: true, md: '3' }]; const T = { ja: 'J', western: 'W', all: 'A' }
  assert.deepEqual(core.groupEntries(e, T).map((x) => x.title), ['A']); assert.deepEqual(core.groupEntries(e.slice(0, 2), T).map((x) => x.title), ['J', 'W']); assert.deepEqual(core.groupEntries(e.slice(0, 2), T, true).map((x) => x.title), ['A'])
})
