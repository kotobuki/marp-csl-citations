const test = require('node:test'); const assert = require('node:assert/strict'); const fs = require('fs'); const path = require('path')
const { Marp } = require('@marp-team/marp-core')
const core = require('../src/core'); const A = (f) => fs.readFileSync(path.join(__dirname, '../assets', f), 'utf8')
const S = (n) => fs.readFileSync(path.join(__dirname, 'fixtures/styles', `${n}.csl`), 'utf8')
const items = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/refs.json'), 'utf8'))
const make = (s = 'ja-first', it = items) => core.createFormatter({ items: it, style: S(`chicago-author-date-ja-mixed-${s}`), locales: { ja: A('locales-ja-JP.xml'), en: A('locales-en-US.xml') } })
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
const info = (n) => core.styleInfo(S(n))
const [CH, WE, APA, NOTE] = ['chicago-author-date-ja-mixed-ja-first', 'chicago-author-date-ja-mixed-western-first', 'apa-ja-mixed', 'chicago-notes-bibliography-ja-mixed-ja-first']
test('スタイルの種類', () => {
  assert.deepEqual([CH, WE, NOTE, APA, 'apa', 'ieee'].map((n) => info(n).split), [true, true, true, false, false, false])
  assert.deepEqual([CH, APA, 'apa'].map((n) => info(n).latin), [false, true, false])
  assert.match(info(APA).updated, /^\d{4}-\d\d-\d\d$/); assert.ok(info(NOTE).note); assert.ok(!info(CH).note)
})
test('スタイルの場所', () => {
  const at = { dir: path.resolve('/deck'), stylesDir: path.resolve('/z/styles') }
  assert.deepEqual(core.locateStyle(APA, at), { file: path.resolve('/z/styles/apa-ja-mixed.csl'), local: false })
  assert.deepEqual(core.locateStyle('apa-ja-mixed.csl', at), core.locateStyle(APA, at))
  assert.deepEqual(core.locateStyle('./apa-ja-mixed.csl', at), { file: path.resolve('/deck/apa-ja-mixed.csl'), local: true })
  assert.deepEqual(core.locateStyle('../styles/x', at), { file: path.resolve('/styles/x.csl'), local: true })
  assert.throws(() => core.locateStyle('styles/apa.csl', at), /\.\//)
})
test('入力の注意', () => {
  const w = (style, item) => core.itemWarnings({ title: '架空', ...item }, info(style)).length
  const kanji = { language: 'ja', author: [{ family: '青木', given: '花子' }] }; const kana = { language: 'jpn', author: [{ family: 'アルバ', given: 'マリア' }] }
  assert.equal(w(CH, kanji), 1); assert.equal(w(CH, { ...kanji, note: 'name-kana: あおき はなこ' }), 0)
  assert.equal(w(APA, kanji), 1); assert.equal(w(APA, { ...kanji, note: 'name-kana: あおき はなこ' }), 1); assert.equal(w(APA, { ...kanji, note: 'name-latin: Aoki, Hanako' }), 0)
  assert.equal(w('ieee', kanji), 0)
  assert.equal(w(CH, kana), 1); assert.equal(w(CH, { ...kana, note: 'name-kana: アルバ，マリア' }), 0); assert.equal(w(CH, { ...kana, language: 'ja' }), 1)
  assert.equal(w(CH, { ...kana, language: 'ja', author: [{ family: 'アルバ', given: '，マリア' }] }), 0)
  assert.equal(w(APA, { ...kana, note: 'name-apa: アルバ, M.', 'original-author': [{ family: 'Alba' }] }), 0)
  for (const l of ['日本語', '', 'jpn-JP']) assert.equal(w(CH, { ...kanji, language: l }), 1)
  for (const i of items) for (const s of [CH, WE, APA]) if (/^(alba|aoki|yamada|doe|roe)/.test(i.id)) assert.deepEqual(core.itemWarnings(i, info(s)), [])
})
test('jpn の文献を和文として扱い、読みで並べる', () => {
  const T = { ja: 'J', western: 'W', all: 'A' }
  const all = [items.map((i) => ({ id: i.id }))]
  const g = (s) => core.groupEntries(make(s).format(all).entries, T, info(`chicago-author-date-ja-mixed-${s}`).split)
  assert.deepEqual(g('ja-first').map((x) => x.title), ['J', 'W']); assert.deepEqual(g('western-first').map((x) => x.title), ['W', 'J'])
  assert.deepEqual(make().format(all).entries.map((e) => e.id).slice(0, 2), ['aoki2020', 'alba2021'])
  assert.match(make().format(all).entries[1].md, /^アルバ，マリア　（2018）2021　『架空の庭』/)
})
test('APA', () => {
  const f3 = core.createFormatter({ items, style: S(APA), locales: { ja: A('locales-ja-JP.xml'), en: A('locales-en-US.xml') } })
  const src = '[@alba2021, {p. 45}] [@aoki2020; @doe2023]'
  assert.equal(core.resolveSource(src, f3).text, '(Alba, 2018 山田・佐藤訳 2021, p. 45) (青木, 2020; Doe, 2023)')
  const { entries } = f3.format(core.sourceCitations(src).map((c) => c.items))
  assert.deepEqual(entries.map((e) => e.id), ['alba2021', 'aoki2020', 'doe2023'])
  assert.deepEqual(core.groupEntries(entries.slice(1), { ja: 'J', western: 'W', all: 'A' }, info(APA).split).map((x) => x.title), ['A'])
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
  assert.ok(core.styleInfo('<style xmlns="http://purl.org/net/xbiblio/csl" class="note" version="1.0"><citation/></style>').note)
  const e = [{ ja: true, md: '1' }, { ja: false, md: '2' }, { ja: true, md: '3' }]; const T = { ja: 'J', western: 'W', all: 'A' }
  assert.deepEqual(core.groupEntries(e, T).map((x) => x.title), ['A']); assert.deepEqual(core.groupEntries(e.slice(0, 2), T).map((x) => x.title), ['J', 'W']); assert.deepEqual(core.groupEntries(e.slice(0, 2), T, false).map((x) => x.title), ['A'])
})
