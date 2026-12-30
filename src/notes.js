'use strict'
// 注。スライドごとに印を振り、脚注（>>>）を組み立てる。
// 注になるのは、注方式の引用と、補足の注（^[説明]、[^名前]）。印は書かれた位置に置く。
// 原稿の文字列とMarpのトークンを同じ形の「単位」にそろえ、印の割り当ては plan で共通に行う。
// 単位: { slide, depth: 引用（>）の深さ, inDiv, footnote: 脚注の段落か, def: [^名前]: の説明, flat: 文字列, cites }
const core = () => require('./core')

const SYMBOLS = ['*', '†', '‡', '§', '‖', '¶']
const HAND = String.raw`<sup>\s*((?:\\?\*|[＊†‡§‖¶])+)\s*<\/sup>`
const MARK = new RegExp(HAND, 'g')
const DEF = new RegExp(String.raw`(^|[\s\u3000。．.、，）)\uE000])${HAND}(\s*[：:]\s*)?`, 'g')
const norm = (m) => m.replace(/\\?\*|＊/g, '*')
const symbol = (n) => SYMBOLS[n % SYMBOLS.length].repeat(Math.floor(n / SYMBOLS.length) + 1)
const markPiece = (m) => ({ mark: m })

// ---- 補足の注 ----
const NAMED = /\[\^([^\s[\]]+)\]/g
const DEF_LINE = /^ {0,3}\[\^([^\s[\]]+)\]:[ \t]*/
const BLOCK = /^\s*(?:(?:[-*+]|\d+[.)])[ \t]|#{1,6}[ \t]|>|<\/?div\b|(?:[-*_][ \t]*){3,}$|=+\s*$)/
const nameOf = (s) => s.toLowerCase()

// 「[^名前]: 説明」の段落。空行か、次の説明か、見出しなどの始まりまでを説明とする
function definitionsOf(src) {
  const defs = []
  let at = 0
  let cur = null
  core().mask(src).split(/(?<=\n)/).forEach((l, line) => {
    const body = l.replace(/\r?\n$/, '')
    const m = body.match(DEF_LINE)
    if (m) defs.push(cur = { name: nameOf(m[1]), label: m[1], at, line, last: line, start: at + m[0].length, end: at + body.length })
    else if (cur && body.trim() && !BLOCK.test(body)) { cur.end = at + body.length; cur.last = line } else cur = null
    at += l.length
  })
  return defs
}

// 本文に書かれた注を探す。^[…] は同じ行の中で閉じる
function writtenNotes(flat, html) {
  const notes = []
  const errors = []
  for (let i = flat.indexOf('^['); i >= 0; i = flat.indexOf('^[', i + 2)) {
    if (i < (notes[notes.length - 1]?.end ?? 0)) { errors.push({ start: i, end: i + 2, message: '注の中に、別の注は書けません' }); continue }
    let open = 1
    let j = i + 2
    for (; j < flat.length && flat[j] !== '\n'; j++) if (flat[j] === '[') open++; else if (flat[j] === ']' && !--open) break
    if (html) errors.push({ start: i, end: i + 2, message: 'HTMLの中では ^[…] を使えません。[^名前] と書いて、説明を別の行に置いてください' })
    else if (open || flat[j] !== ']') errors.push({ start: i, end: i + 2, message: '注（^[…]）が、同じ行の中で閉じていません。長い注は [^名前] と書いて、説明を別の行に置いてください' })
    else if (/[(:]/.test(flat[j + 1] || '')) errors.push({ start: i, end: j + 1, message: '注（^[…]）の直後に、半角の ( と : は置けません。リンクと解釈されます' })
    else notes.push({ start: i, end: j + 1, from: i + 2, to: j })
  }
  const inline = [...notes]
  for (const m of flat.matchAll(NAMED)) {
    const end = m.index + m[0].length
    const host = inline.find((n) => m.index >= n.start && m.index < n.end)
    if (host) errors.push({ start: m.index, end, message: '注の中に、別の注は書けません' })
    else if (/[(:]/.test(flat[end] || '')) errors.push({ start: m.index, end, message: '注（[^名前]）の直後に、半角の ( と : は置けません。リンクと解釈されます' })
    else notes.push({ start: m.index, end, name: nameOf(m[1]), label: m[1] })
  }
  return { notes: notes.sort((a, b) => a.start - b.start), errors }
}
const hasNotes = (src) => /\^\[|\[\^/.test(core().mask(src))
// 引用と注を読み取る
function read(u) {
  u.cites = core().findCitations(u.flat)
  const { notes, errors } = writtenNotes(u.flat, u.html)
  const nested = u.def || u.footnote
  u.notes = nested ? [] : notes
  u.errors = nested ? notes.map((n) => ({ ...n, message: '注の中に、別の注は書けません' })) : errors
  // ^[@キー] は、中身が引用だけの注
  for (const n of u.notes) if (u.cites.some((c) => c.index === n.start + 1)) { n.from--; n.to++ }
}

// 脚注の段落を、注ごとの範囲に分ける。印の後にコロンがない場合は、段落の先頭だけを注とみなす
function definitions(flat) {
  const found = []
  for (const m of flat.matchAll(DEF)) {
    const at = m.index + m[1].length
    if (!m[3] && flat.slice(0, at).trim()) continue
    found.push({ at, mark: norm(m[2]), start: m.index + m[0].length })
  }
  const trimEnd = (s, e) => s + flat.slice(s, e).replace(/[\s\u3000>]+$/, '').length
  const defs = found.map((d, i) => ({ ...d, end: trimEnd(d.start, found[i + 1]?.at ?? flat.length) }))
  return { head: { start: 0, end: trimEnd(0, found[0]?.at ?? flat.length) }, defs }
}

// texts: 単位の順、引用の順に並べた整形結果（citeprocのHTML。未登録ならundefined）
function plan(units, texts, note) {
  const slides = new Map()
  const warnings = []
  const named = new Map()
  let n = 0
  for (const u of units) {
    const problem = (x, message) => warnings.push({ u, start: x.start, end: x.end, message })
    u.edits = [] // 本文の置き換え
    u.inner = [] // 注の中の引用の置き換え
    u.errors.forEach((e) => problem(e, e.message))
    if (u.def) {
      const label = { start: u.def.at - u.start, end: 0 }
      if (named.has(u.def.name)) problem(label, `[^${u.def.label}] の説明が2つあります。先に書いた説明を使います`)
      else if (!u.flat.trim()) problem(label, `[^${u.def.label}] の説明が空です`)
      else named.set(u.def.name, { u, start: 0, end: u.flat.length, used: false, label })
    } else if (!slides.has(u.slide)) slides.set(u.slide, { units: [], refs: [], defs: [], reserved: new Set() })
    const s = slides.get(u.slide)
    if (!u.def) s.units.push(u)
    for (const c of u.cites) {
      const html = texts[n++]
      const end = c.index + c.raw.length
      const host = u.def ? { to: u.flat.length } : u.notes.find((x) => c.index >= x.start && c.index < x.end)
      const edits = host ? u.inner : u.edits
      if (!html) edits.push({ start: c.index, end, out: [{ missing: c.raw }] })
      else if (!note) edits.push({ start: c.index, end, out: [{ note: html }] })
      else if (host || u.depth >= 2) {
        // 引用文の出典と注の中では、その場に短縮形を出す。文が続くときは末尾の句点を省く
        const rest = u.flat.slice(end, host?.to).split('\n')[0].replace(/[*_\uE000\s\u3000]/g, '')
        edits.push({ start: c.index, end, out: [{ note: rest && !rest.startsWith('<sup>') ? html.replace(/[.。]((?:<\/[^>]+>)*)$/, '$1') : html }] })
      } else {
        const start = c.index - u.flat.slice(0, c.index).match(/ *$/)[0].length
        s.refs.push({ u, start, end, key: `c${JSON.stringify(c.items)}`, html })
      }
    }
    if (u.def) continue
    for (const x of u.notes) s.refs.push({ u, start: x.start, end: x.end, ...(x.name ? { key: `n${x.name}`, name: x.name, label: x.label } : { key: `i${units.indexOf(u)}:${x.start}`, text: { u, start: x.from, end: x.to } }) })
    if (u.footnote) {
      const d = definitions(u.flat)
      if (u.inDiv && !d.defs.length) continue // 図版の中の、印のない注釈
      u.note = d
      d.defs.forEach((x) => s.defs.push({ ...x, u }))
    } else {
      for (const m of u.flat.matchAll(MARK)) s.refs.push({ u, start: m.index, end: m.index + m[0].length, key: `h${norm(m[1])}`, hand: norm(m[1]) })
    }
  }
  for (const s of slides.values()) {
    s.refs = s.refs.filter((r) => {
      if (!r.name) return true
      const d = named.get(r.name)
      if (!d) { warnings.push({ u: r.u, start: r.start, end: r.end, message: `[^${r.label}] の説明がありません。「[^${r.label}]: 説明」の行を加えてください` }); return false }
      d.used = true
      r.text = d
      return true
    })
  }
  for (const d of named.values()) if (!d.used) warnings.push({ u: d.u, ...d.label, message: `[^${d.u.def.label}] が、本文で使われていません` })
  for (const [id, s] of slides) {
    const warn = (u, start, end, message) => warnings.push({ u, start, end, message })
    const defOf = new Map()
    for (const d of s.defs) {
      if (defOf.has(d.mark)) warn(d.u, d.at, d.start, `同じ印（${d.mark}）の脚注が、1枚のスライドに2つあります`)
      else defOf.set(d.mark, d)
    }
    const used = new Set(s.refs.filter((r) => r.hand).map((r) => r.hand))
    for (const r of s.refs) if (r.hand && !defOf.has(r.hand)) { s.reserved.add(r.hand); warn(r.u, r.start, r.end, `印（${r.hand}）に対応する脚注（>>>）が、このスライドにありません`) }
    for (const d of s.defs) if (!used.has(d.mark)) { s.reserved.add(d.mark); warn(d.u, d.at, d.start, `脚注の印（${d.mark}）が、スライドの本文にありません`) }
    s.id = id
    s.notes = []
    if (!s.refs.some((r) => r.html || r.text)) continue // 自動の注がなければ、手書きの印も脚注もそのまま
    const assigned = new Map()
    let k = 0
    for (const r of s.refs.sort((a, b) => units.indexOf(a.u) - units.indexOf(b.u) || a.start - b.start)) {
      if (r.hand && !defOf.has(r.hand)) { r.u.edits.push({ start: r.start, end: r.end, out: [markPiece(r.hand)] }); continue }
      if (!assigned.has(r.key)) {
        let m
        do m = symbol(k++); while (s.reserved.has(m))
        assigned.set(r.key, m)
        s.notes.push(r.html ? { mark: m, html: r.html } : { mark: m, def: r.text || defOf.get(r.hand) })
        if (assigned.size === SYMBOLS.length + 1) warn(r.u, r.start, r.end, `1枚のスライドに注が${SYMBOLS.length}つより多くあります。スライドを分けることを検討してください`)
      }
      r.u.edits.push({ start: r.start, end: r.end, out: [markPiece(assigned.get(r.key))] })
    }
    // 対応する印のない脚注と、同じ印の2つ目の脚注も、消さずに残す
    for (const d of s.defs) if (!used.has(d.mark) || defOf.get(d.mark) !== d) s.notes.push({ mark: d.mark, def: d })
    const own = s.units.filter((u) => u.note)
    s.target = own.find((u) => !u.inDiv) || own[0]
    s.heads = own.filter((u) => u.note.head.end > 0)
    s.drop = own.filter((u) => u !== s.target)
  }
  for (const u of units) u.edits.sort((a, b) => a.start - b.start)
  return { slides: [...slides.values()], warnings }
}

// 脚注の中身を、断片の並びにする。slice は単位の一部を、整形を済ませた断片にして返す
function footnote(s, slice, space) {
  const out = []
  const add = (list) => { if (out.length) out.push(space); out.push(...list) }
  for (const u of s.heads) add(slice(u, 0, u.note.head.end))
  for (const n of s.notes) add([markPiece(n.mark), { text: '：' }, ...(n.def ? slice(n.def.u, n.def.start, n.def.end, n.def.mark ? n.def.u.edits : n.def.u.inner) : [{ note: n.html }])])
  return out
}

// ---- 原稿の文字列 ----
// HTMLのブロックの始まり（CommonMarkの6番目と7番目の規則）
const HTML_BLOCK = /^ {0,3}<\/?(?:address|article|aside|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|nav|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:\s|\/?>|$)/i
const HTML_LINE = /^ {0,3}<\/?[a-z][^<>]*>\s*$/i
function headingDivider(src) {
  const m = src.match(/^(?:<!--\s*)?headingDivider:\s*(\[[^\]]*\]|\d)/m)
  if (!m) return null
  const levels = (m[1].match(/\d/g) || []).map(Number)
  return m[1].startsWith('[') ? (l) => levels.includes(l) : (l) => l <= levels[0]
}
function textUnits(src) {
  const { mask, splitSlides } = core()
  const masked = mask(src)
  const divide = headingDivider(src)
  const found = definitionsOf(src)
  const units = found.map((d) => ({ def: d, depth: 3, start: d.start, end: d.end }))
  const ends = [] // 各スライドの終わり
  for (const sl of splitSlides(src)) {
    let slide = ends.length
    ends.push(sl.end)
    let pos = sl.start
    let div = 0
    let prev = null // 直前の行。空行ならnull
    for (const line of masked.slice(sl.start, sl.end).split(/(?<=\n)/)) {
      const start = pos
      pos += line.length
      if (found.some((d) => start >= d.at && start < d.end)) { prev = null; continue }
      const [, indent, quote] = line.match(/^([ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)*)((?:>[ \t]?)*)/)
      const at = indent.length + quote.length
      const body = line.slice(at).replace(/\r?\n$/, '')
      const h = divide && !quote && body.match(/^(#{1,6})[ \t]/)
      if (h && divide(h[1].length) && masked.slice(sl.start, start).trim()) { ends[slide] = start; slide = ends.length; ends.push(sl.end) }
      if (!body.trim()) { prev = null; continue }
      const block = /^\s*(?:(?:[-*+]|\d+[.)])[ \t]|#{1,6}[ \t]|<\/?div\b)/.test(body)
      const own = (quote.match(/>/g) || []).length
      // 記号を省いて書いた続きの行は、直前の行と同じ段落に入る
      const depth = prev && !block && !/\S/.test(indent) ? Math.max(own, prev.depth) : own
      const footnote = depth >= 3 && !block
      const inDiv = div > 0
      div += (body.match(/<div\b/g) || []).length - (body.match(/<\/div>/g) || []).length
      if (footnote && prev?.footnote && prev.depth === depth) prev.end = start + at + body.length
      else units.push(prev = { slide, depth, html: HTML_BLOCK.test(body) || (!prev && HTML_LINE.test(body)) || !!prev?.html, footnote, inDiv, line: start, prefix: src.slice(start, start + at), start: start + at, end: start + at + body.length })
    }
  }
  units.sort((a, b) => a.start - b.start)
  for (const u of units) { u.flat = masked.slice(u.start, u.end); read(u) }
  return { units, ends }
}

function planSource(src, formatter, nocite) {
  const { units, ends } = textUnits(src)
  const { texts, missing } = formatter.format(units.flatMap((u) => u.cites.map((c) => c.items)), nocite)
  return { ...plan(units, texts, formatter.note), units, ends, missing }
}
function resolveNotes(src, formatter, nocite) {
  const { toMarkdown } = core()
  const { units, ends, slides, missing } = planSource(src, formatter, nocite)
  // * は、Markdownの強調にならない形で書く（HTMLの中では、そのままでよい）
  const md = (p, u) => (p.mark ? `<sup>${p.mark.replace(/\*/g, u?.html ? '*' : '\\*')}</sup>` : p.note ? toMarkdown(p.note) : p.missing ?? p.text)
  const slice = (u, from, to, edits = u.edits) => {
    const out = []
    let at = from
    for (const e of edits.filter((x) => x.start >= from && x.end <= to)) {
      out.push({ text: src.slice(u.start + at, u.start + e.start) }, ...e.out)
      at = e.end
    }
    return [...out, { text: src.slice(u.start + at, u.start + to) }]
  }
  const changes = [] // { start, end, text }
  const done = new Set()
  const eol = src.includes('\r\n') ? '\r\n' : '\n'
  for (const s of slides) {
    if (!s.notes.length) continue
    const text = footnote(s, slice, { text: '　' }).map((p) => md(p)).join('')
    if (s.target) {
      const prefix = s.target.prefix.replace(/[^\s>]/g, ' ')
      changes.push({ start: s.target.start, end: s.target.end, text: text.replace(/\n[ \t>]*/g, `\n${prefix}`) })
      for (const u of s.drop) changes.push({ start: u.start, end: u.end, text: '' })
      ;[s.target, ...s.drop].forEach((u) => done.add(u))
    } else {
      const end = ends[s.id]
      const lines = text.replace(/\r?\n[ \t]*/g, `${eol}>>> `)
      const kept = src.slice(0, end).replace(/\s+$/, '').length
      changes.push({ start: kept, end, text: `${eol}${eol}>>> ${lines}${eol}${end < src.length ? eol : ''}` })
    }
  }
  const written = units.filter((u) => u.def)
  const lastOf = (i) => (written[i + 1]?.def.line === written[i].def.last + 1 ? lastOf(i + 1) : written[i]) // 続けて書いた説明の最後
  for (const [i, u] of written.entries()) {
    done.add(u)
    const blank = /^(?:\r?\n){2}|^\s*$/.test(src.slice(lastOf(i).end)) // 前後が空行なら、空行を1つにする
    const start = u.def.at - (src.slice(0, u.def.at).match(blank ? /(?:\r?\n)+$/ : /\r?\n$/)?.[0].length ?? 0)
    changes.push({ start, end: u.end, text: '' })
  }
  for (const u of units) if (!done.has(u)) for (const e of u.edits) changes.push({ start: u.start + e.start, end: u.start + e.end, text: e.out.map((p) => md(p, u)).join('') })
  let out = ''
  let at = 0
  for (const c of changes.sort((a, b) => a.start - b.start || a.end - b.end)) { out += src.slice(at, c.start) + c.text; at = c.end }
  return { text: out + src.slice(at), missing }
}

// ---- Marpのトークン ----
const clone = (t, props) => Object.assign(Object.create(Object.getPrototypeOf(t)), t, props)
// 説明の行は、Marpがリンクの定義とみなして消すことがある。原稿から読み取り、同じ設定で別に解析しておく
const GUARD = '：'
const fmOf = (src) => src.match(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/)?.[0] ?? ''
function parseDefinitions(src, parse) {
  const defs = definitionsOf(src)
  if (!defs.length) return []
  const text = defs.map((d) => GUARD + src.slice(d.start, d.end)).join('\n\n')
  const inlines = parse(`${fmOf(src).replace(/^headingDivider:.*$/m, '')}\n${text}\n`, {}).filter((t) => t.type === 'inline')
  if (inlines.length !== defs.length) throw new Error('注の説明を読み取れませんでした')
  return defs.map((def, i) => ({ def, raw: src.slice(def.at, def.end), token: inlines[i] }))
}
const flatten = (u) => { u.parts = (u.token.children || []).map((c) => (c.type === 'text' || c.type === 'html_inline' ? c.content : /break$/.test(c.type) ? '\n' : '\uE000')); u.flat = u.parts.join('') }

// 説明の行がリンクの定義とみなされると、[^名前] や、[…][^名前] の全体がリンクになる。文字に戻す
function unlink(t, names, references) {
  const c = t.children || []
  const text = (from, content) => { const x = clone(from, { type: 'text', tag: '', attrs: null, nesting: 0, content }); return x }
  for (let k = 0; k < c.length; k++) {
    if (c[k].type !== 'link_open') continue
    const end = c.findIndex((x, i) => i > k && x.type === 'link_close')
    if (end < 0) continue
    const href = c[k].attrGet('href')
    const matches = (name) => names.has(nameOf(name)) && (!references || references[`^${name}`.toLowerCase().toUpperCase()]?.href === href)
    const label = end === k + 2 && c[k + 1].type === 'text' ? c[k + 1].content.match(/^\^([^\s[\]]+)$/)?.[1] : null
    // 同じURLを指す普通のリンクと区別するため、リンクの文字の終わりが原稿と合うかも確かめる
    const tail = c.slice(k + 1, end).map((x) => x.content).join('').slice(-6)
    const after = [...t.content.matchAll(/([^[\]]*)\]\[\^([^\s[\]]+)\]/g)].find((m) => m[1].replace(/[*_`~]+$/, '').endsWith(tail) && matches(m[2]))?.[2]
    if (label && matches(label) && !t.content.includes(`[^${label}](`)) { c[k] = text(c[k], '['); c[end] = text(c[end], ']') }
    else if (after) { c[k] = text(c[k], '['); c[end] = text(c[end], `][^${after}]`) }
  }
}

function tokenUnits(tokens, defs, references) {
  const { mask } = core()
  const units = []
  const names = new Set(defs.map((d) => d.def.name))
  const pending = [...defs]
  const lines = new Set(defs.flatMap(({ def }) => Array.from({ length: def.last - def.line + 1 }, (_, i) => def.line + i)))
  const flush = (line) => {
    while (pending.length && pending[0].def.line < line) {
      const { def, token } = pending.shift()
      token.children[0].content = token.children[0].content.slice(GUARD.length)
      const u = { def, depth: 3, token }
      flatten(u)
      units.push(u)
    }
  }
  let slide = -1
  let depth = 0
  let div = 0
  let line = -1
  tokens.forEach((t, i) => {
    if (t.map && t.type !== 'marpit_slide_open') { line = t.map[0]; flush(line) }
    if (t.type === 'marpit_slide_open') { slide++; div = 0 }
    else if (t.type === 'blockquote_open') depth++
    else if (t.type === 'blockquote_close') depth--
    else if (t.type === 'html_block') {
      for (const d of defs) t.content = t.content.replace(`\n${d.raw}`, '')
      units.push({ slide, depth, inDiv: div > 0, footnote: false, html: true, token: t, flat: mask(t.content) })
      div += (t.content.match(/<div\b/g) || []).length - (t.content.match(/<\/div>/g) || []).length
    } else if (t.type === 'inline') {
      // 説明だけの段落は、表示から除く
      if (lines.has(line) && tokens[i - 1]?.type === 'paragraph_open' && !depth) { units.push({ gone: t }); return }
      const c = t.children || []
      if (names.size) unlink(t, names, references)
      const u = { slide, depth, inDiv: div > 0, token: t }
      flatten(u)
      // 段落のすぐ後に続けて書いた説明を除く
      const cut = lines.size ? u.flat.search(/\n\[\^[^\s[\]]+\]:/) : -1
      if (cut >= 0) {
        let at = 0
        t.children = c.filter((x, k) => { const keep = at < cut; at += u.parts[k].length; return keep })
        flatten(u)
      }
      u.footnote = depth >= 3 && tokens[i - 1]?.type === 'paragraph_open' && !/list_item/.test(tokens[i - 2]?.type)
      units.push(u)
    }
  })
  flush(Infinity)
  const gone = units.filter((u) => u.gone).map((u) => u.gone)
  const kept = units.filter((u) => !u.gone)
  kept.forEach(read)
  return { units: kept, gone }
}
function transformNotes(tokens, formatter, nocite, { defs = [], references } = {}) {
  const { toText } = core()
  const { units, gone } = tokenUnits(tokens, defs, references)
  const { texts } = formatter.format(units.flatMap((u) => u.cites.map((c) => c.items)), nocite)
  const { slides } = plan(units, texts, formatter.note)
  const Token = tokens[0]?.constructor
  const make = (type, content) => { const t = new Token(type, '', 0); t.content = content; return t }
  const toTokens = (p) => {
    if (p.token) return [p.token]
    if (p.mark) return [make('html_inline', '<sup>'), make('text', p.mark), make('html_inline', '</sup>')]
    if (p.missing) return [make('text', `⚠${p.missing}`)]
    if (!p.note) return p.text ? [make('text', p.text)] : []
    return p.note.split(/(<\/?(?:i|b|sup|sub)>)/).filter(Boolean)
      .map((x) => (/^<\/?(?:i|b|sup|sub)>$/.test(x) ? make('html_inline', x.replace(/^(<\/?)i>/, '$1em>')) : make('text', toText(x))))
  }
  const slice = (u, from, to, edits = u.edits) => {
    const out = []
    const copy = (a, b) => {
      let at = 0
      u.parts.forEach((p, i) => {
        const s = Math.max(a, at)
        const e = Math.min(b, at + p.length)
        const c = u.token.children[i]
        if (s < e || (!p.length && at >= a && at < b)) out.push({ token: s === at && e === at + p.length ? c : clone(c, { content: p.slice(s - at, e - at) }) })
        at += p.length
      })
    }
    let at = from
    for (const x of edits.filter((e) => e.start >= from && e.end <= to)) { copy(at, x.start); out.push(...x.out); at = x.end }
    copy(at, to)
    return out
  }
  const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const drop = new Set(gone)
  const append = new Map()
  const done = new Set()
  for (const s of slides) {
    if (!s.notes.length) continue
    const children = footnote(s, slice, { text: '　' }).flatMap(toTokens)
    if (s.target) {
      done.add(s.target)
      s.target.next = children
      s.drop.forEach((u) => { done.add(u); drop.add(u.token) })
    } else append.set(s.id, children)
  }
  for (const u of units) {
    if (u.next || u.def) continue
    if (done.has(u) || !u.edits.length) continue
    if (u.parts) u.next = slice(u, 0, u.flat.length).flatMap(toTokens)
    else {
      let out = ''
      let at = 0
      for (const e of u.edits) {
        out += u.token.content.slice(at, e.start) + e.out.flatMap(toTokens).map((t) => (t.type === 'text' ? escape(t.content) : t.content)).join('')
        at = e.end
      }
      u.token.content = out + u.token.content.slice(at)
    }
  }
  units.forEach((u) => { if (u.next) u.token.children = u.next })

  const open = (type, tag, level) => { const t = new Token(type, tag, 1); t.block = true; t.level = level; return t }
  const close = (type, tag, level) => { const t = new Token(type, tag, -1); t.block = true; t.level = level; return t }
  const result = []
  let slide = -1
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t.type === 'marpit_slide_open') slide++
    if (t.type === 'marpit_slide_close' && append.has(slide)) {
      const l = t.level + 1
      const inline = new Token('inline', '', 0)
      Object.assign(inline, { block: true, level: l + 4, children: append.get(slide) })
      result.push(...[0, 1, 2].map((k) => open('blockquote_open', 'blockquote', l + k)), open('paragraph_open', 'p', l + 3), inline,
        close('paragraph_close', 'p', l + 3), ...[2, 1, 0].map((k) => close('blockquote_close', 'blockquote', l + k)))
    }
    if (t.type === 'paragraph_open' && drop.has(tokens[i + 1])) { i += 2; continue }
    // 中身を移して空になった引用も消す
    if (t.type === 'blockquote_close' && result[result.length - 1]?.type === 'blockquote_open' && drop.size) { result.pop(); continue }
    result.push(t)
  }
  tokens.splice(0, tokens.length, ...result)
  return tokens
}

// 「問題」パネル用。位置は原稿の先頭から数える
const noteWarnings = (src, formatter, nocite) => planSource(src, formatter, nocite).warnings
  .map((w) => ({ start: w.u.start + w.start, end: w.u.start + w.end, message: w.message }))

module.exports = { hasNotes, parseDefinitions, resolveNotes, transformNotes, noteWarnings }
