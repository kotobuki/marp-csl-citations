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
  assert.equal(w(CH, kanji), 1); assert.equal(w(CH, { ...kanji, note: 'name-kana: あおき || はなこ' }), 0)
  assert.equal(w(APA, kanji), 1); assert.equal(w(APA, { ...kanji, note: 'name-kana: あおき || はなこ' }), 1); assert.equal(w(APA, { ...kanji, note: 'name-latin: Aoki || Hanako' }), 0)
  assert.equal(w('ieee', kanji), 0)
  assert.equal(w(CH, kana), 1); assert.equal(w(CH, { ...kana, note: 'name-kana: アルバ || マリア' }), 0); assert.equal(w(CH, { ...kana, language: 'ja' }), 1)
  assert.equal(w(CH, { ...kana, language: 'ja', author: [{ family: 'アルバ', given: '，マリア' }] }), 0)
  assert.equal(w(APA, { ...kana, note: 'name-apa: アルバ || M.', 'original-author': [{ family: 'Alba' }] }), 0)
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

// ---- 注 ----
const LOC = { ja: A('locales-ja-JP.xml'), en: A('locales-en-US.xml') }
const nf = core.createFormatter({ items, style: S(NOTE), locales: LOC })
const af = core.createFormatter({ items, style: S(CH), locales: LOC })
const FM = '---\nmarp: true\n---\n\n'
// 書き出しの結果を返す。プレビューと同じ表示になることも確かめる（見出しのidは表示に出ないので除く）
const notes = (body, fm = FM, f = nf) => {
  const src = fm + body; const { text } = core.resolveSource(src, f)
  const html = (s, preview) => {
    const md = new Marp({ script: false, html: true }).markdown
    const parsed = preview ? core.parsePreview((x, e) => md.parse(x, e), s, {}) : { tokens: md.parse(s, {}) }
    return md.renderer.render(preview ? core.transformTokens(parsed.tokens, f, core.nociteKeys(s), parsed.notes) : parsed.tokens, md.options, {}).replace(/ id="[^"]*"/g, '').replace(/\n+/g, '\n')
  }
  assert.equal(html(src, true), html(text).replace('[@none]', '⚠[@none]'), body)
  return text.slice(fm.length)
}
const warned = (body, f = nf) => core.noteWarnings(FM + body, f, []).map((w) => (FM + body).slice(w.start, w.end))
const D = 'Doe, *An Imaginary Book*'
const s1 = (m) => `<sup>${m}</sup>`
const AST = s1('\\*')
test('注: 印は書いた位置に置き、本文に出る順に振る', () => {
  assert.equal(notes(`確信[@doe2023, {p. 48}]。^[補足[link](https://e.com)。[@aoki2020, {p. 30}]も*参照*。]\n\n> 引用\n>> [@roe2017, {p. 3}; @doe2023, {p. 48}に引用]\n\n- 由来[@doe2023, {p. 48}]\n- claim. [@aoki2020, {p. 12}]\n`),
    `確信${AST}。${s1('†')}\n\n> 引用\n>> Roe, “An Imaginary Article,” 3; ${D}, 48に引用.\n\n- 由来${AST}\n- claim.${s1('‡')}\n\n>>> ${AST}：${D}, 48.　${s1('†')}：補足[link](https://e.com)。青木「架空の論文」、30も*参照*。　${s1('‡')}：青木「架空の論文」、12。\n`)
})
test('注: 説明を別の行に書く', () => {
  const src = `主張[^h]、[^Long]、[^h]。\n続き[^k]\n[^k]: 一語\n[^h]: 二語 です\n\n- 項目[^z]\n[^z]: 三語\n- 項目2\n\n[^Long]: 複数行の\n説明[@doe2023, {p. 3}]も。\n\n---\n\n# 次[^h]\n`
  const want = (d) => `主張${AST}、${s1('†')}、${AST}。\n続き${s1('‡')}\n\n- 項目${s1('§')}\n- 項目2\n\n>>> ${AST}：二語 です　${s1('†')}：複数行の\n>>> 説明${d}も。　${s1('‡')}：一語　${s1('§')}：三語\n\n---\n\n# 次${AST}\n\n>>> ${AST}：二語 です\n`
  assert.equal(notes(src), want(`${D}, 3`))
  assert.equal(notes(src, FM, af), want('（Doe 2023, 3）'))
  assert.deepEqual(warned(src), [])
})
test('注: 引用や注のすぐ後に [^名前] を続ける', () => {
  const src = 'a[@doe2023][^h]、b^[短い][^k]、c[^h][^k]、d[^k][^h][@roe2017]。[リンク](https://e.com)と[*強調*][^h]\n\n[^h]: 一語\n[^k]: https://e.com\n'
  assert.ok(notes(src).startsWith(`a${AST}${s1('†')}、b${s1('‡')}${s1('§')}、c${s1('†')}${s1('§')}、d${s1('§')}${s1('†')}${s1('‖')}。[リンク](https://e.com)`), notes(src))
  notes(src, FM, af)
})
test('注: 著者年方式では、補足の注だけを脚注にする', () => {
  assert.equal(notes('a[@doe2023]^[補足]。\n\n---\n\nb<sup>＊</sup>\n\n>>> <sup>＊</sup>：手書き\n', FM, af), `a（Doe 2023）${AST}。\n\n>>> ${AST}：補足\n\n---\n\nb<sup>＊</sup>\n\n>>> <sup>＊</sup>：手書き\n`)
  assert.equal(notes('a^[補足]\n', FM, core.PLAIN), `a${AST}\n\n>>> ${AST}：補足\n`)
})
test('注: 中略などの角括弧とコードは変えない', () => {
  assert.equal(notes('中略[…]と[2021]、`^[x]`、`[^y]`。\n'), '中略[…]と[2021]、`^[x]`、`[^y]`。\n')
  assert.equal(core.hasNotes(FM + '`^[x]` [2021]'), false)
})
test('注: 脚注のないスライドに加え、スライドごとに印を戻す', () => {
  const want = `a${AST}\n\n<!-- [@x] -->\n\n>>> ${AST}：${D}.\n\n---\n\n![bg](x.png)\n\nb${AST}。\n\n>>> ${AST}：アルバ『架空の庭』。\n`
  const src = 'a [@doe2023]\n\n<!-- [@x] -->\n\n---\n\n![bg](x.png)\n\nb[@alba2021]。\n'
  const crlf = (s) => s.replace(/\n/g, '\r\n')
  assert.equal(notes(src), want); assert.equal(notes(crlf(src), crlf(FM)), crlf(want))
  assert.equal(notes(crlf('a[^h]\n\n[^h]: 説明\n続き\n'), crlf(FM)), crlf(`a${AST}\n\n>>> ${AST}：説明\n>>> 続き\n`))
  assert.equal(notes('# a\n\nx[@doe2023]\n\n## b\n\ny[^h]\n\n[^h]: 説明\n', FM.replace('true', 'true\nheadingDivider: 2')).match(/>>> <sup>\\\*/g).length, 2)
})
test('注: 手書きの印', () => {
  const only = `x${s1('†')}\n\n>>> ${s1('＊')}：a　${s1('†')}：b\n`
  assert.equal(notes(only), only) // 自動の注がないスライドでは変えない
  assert.equal(notes(`x${s1('＊')}。^[自動]y${s1('†')}\n\n>>> ${s1('＊')}：a　${s1('†')}：b\n`), `x${AST}。${s1('†')}y${s1('‡')}\n\n>>> ${AST}：a　${s1('†')}：自動　${s1('‡')}：b\n`)
  assert.equal(notes(`x\n\n>>> 出典は[@doe2023]。\n`), `x\n\n>>> 出典は${D}。\n`)
})
test('注: 複数の段落、図版の注釈、HTML、表', () => {
  const o = notes(`x[@doe2023]${s1('†')}${s1('＊')}\n\n>>> ${s1('＊')}：星\n>>> 続き　${s1('†')}：剣\n>>>\n>>> 印なし\n`)
  assert.ok(o.includes(`>>> 印なし　${AST}：${D}.　${s1('†')}：剣　${s1('‡')}：星\n>>> 続き`), o)
  const p = notes(`<div class="figure">\n\n>>> 図の注[@roe2017]\n\n</div>\n\n<div>枠[@alba2021]。[^t]</div>\n\n| a[@roe2017] | b^[表] |\n|---|---|\n| c | [@doe2023] |\n\n[^t]: 枠の注\n`)
  assert.ok(p.includes('>>> 図の注Roe, “An Imaginary Article.”\n')); assert.ok(p.includes(`<div>枠<sup>*</sup>。${s1('†')}</div>`), p); assert.ok(p.includes(`| a${s1('‡')} | b${s1('§')} |`), p)
})
test('注: 対応しない印、未登録のキー、多すぎる注', () => {
  const src = `x${s1('‡')}[@doe2023] y${s1('＊')} [@none]\n\n>>> ${s1('＊')}：a　${s1('§')}：余り\n`
  assert.equal(notes(src), `x${s1('‡')}${AST} y${s1('†')} [@none]\n\n>>> ${AST}：${D}.　${s1('†')}：a　${s1('§')}：余り\n`)
  assert.deepEqual(warned(src), [s1('‡'), `${s1('§')}：`]); assert.deepEqual(warned(`x${s1('＊')}[@doe2023]\n\n>>> ${s1('＊')}：a\n`), [])
  const many = [1, 2, 3, 4, 5, 6, 7].map((n) => `[@doe2023, ${n}]`).join('')
  assert.ok(notes(many).includes(`${s1('\\*\\*')}：${D}, 7.`)); assert.equal(warned(many).length, 1)
})
test('注: 書き方の誤りを知らせ、原稿の文字を残す', () => {
  const src = 'a[^none] c^[a^[b]] d^[x](y)\n\n<div>e^[z]</div>\n\n[^h]: 使わない\n[^d]: 一\n[^d]: 二\n\nf[^d] g^[閉じない\n'
  assert.ok(notes(src).startsWith(`a[^none] c${AST} d^[x](y)\n\n<div>e^[z]</div>\n\nf${s1('†')} g^[閉じない\n`), notes(src))
  assert.deepEqual(warned(src, af).sort(), ['[^d]: ', '[^h]: ', '[^none]', '^[', '^[', '^[', '^[x]'])
})
test('前置きと後置きのスペース', () => {
  const one = (s, f) => core.resolveSource(FM + s, f).text.slice(FM.length)
  assert.equal(one('[代表的なものに、 @aoki2020 がある]', af), '（代表的なものに、青木 2020がある）')
  assert.equal(one('[see @doe2023 for details]', af), '（see Doe 2023 for details）')
  assert.ok(notes('x[代表的なものに、 @aoki2020 がある]。\n').endsWith('：代表的なものに、青木「架空の論文」がある。\n'))
})
test('注: 目録は完全な書誌', () => {
  const { entries } = nf.format([[{ id: 'doe2023' }], [{ id: 'aoki2020' }]])
  assert.deepEqual(entries.map((e) => e.md), ['青木花子「架空の論文」『架空雑誌』第12巻第3号（2020）：1–20。https://doi.org/10.0000/example', 'Doe, Jane. *An Imaginary Book*. Example Press, 2023.'])
})
