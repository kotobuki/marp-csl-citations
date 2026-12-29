'use strict'
// 引用の解釈、整形、目録の生成。VS Codeに依存しない部分。
const CSL = require('citeproc')
const yaml = require('js-yaml')

const LABELS = {
  'p.': 'page', 'pp.': 'page', 'ch.': 'chapter', 'chap.': 'chapter', 'subch.': 'chapter', 'sec.': 'section', 'subsec.': 'section', 'Sec.': 'section',
  'fig.': 'figure', 'pt.': 'part', 'vol.': 'volume', 'no.': 'issue', 'n.': 'note', 'l.': 'line', 'col.': 'column',
  'para.': 'paragraph', 'subpara.': 'paragraph', 'sv.': 'sub-verbo', 'vrs.': 'verse', 'op.': 'opus', 'bk.': 'book', 'fol.': 'folio',
}
const AUTO_CLASS = 'citations-auto'
const CITE = /\[([^[\]]*@[^[\]]*)\](?![(:])/g
const JA = /[\u3040-\u30ff\u3400-\u9fff]/

function parseLocator(rest) {
  let s = rest.trim()
  if (!s) return {}
  let suffix = ''
  let explicit = false
  const braced = s.match(/^\{([^}]*)\}\s*(.*)$/s)
  if (braced) { s = braced[1].trim(); suffix = braced[2]; explicit = true }
  const m = s.match(/^([A-Za-z]+\.)\s*(.+)$/s)
  let label = m && LABELS[m[1]]
  if (label) s = m[2]
  else if (explicit || /^(\d|[ivxlcdm]+\b)/.test(s)) label = 'page'
  else return { suffix: `, ${rest.trim()}` }
  if (!explicit) {
    const n = s.match(/^([\dA-Za-z.:–-]+(?:\s*,\s*[\d–-]+)*)(.*)$/s)
    if (n) { s = n[1]; suffix = n[2].trim() }
  }
  const out = { label, locator: s.trim() }
  if (suffix) out.suffix = /^[A-Za-z0-9(]/.test(suffix) ? ` ${suffix}` : suffix
  return out
}

// "[...]" の中身を引用として解釈する。引用でなければ null
function parseCluster(body) {
  if (body.includes('<')) return null // HTMLタグを含むと、プレビューと書き出しで結果が変わる
  const items = []
  for (const part of body.split(';')) {
    const m = part.match(/^(.*?)(-?)@(?:\{([^}]+)\}|([\p{L}\p{N}_](?:[\p{L}\p{N}_:.#$%&\-+?<>~/]*[\p{L}\p{N}_])?))\s*(?:,\s*(.*)|(\s.*))?$/su)
    if (!m) return null
    if (m[1] && /[A-Za-z0-9]$/.test(m[1])) return null // メールアドレスなど
    const item = { id: m[3] || m[4], ...parseLocator(m[5] || '') }
    if (m[6] && m[6].trim()) item.suffix = m[6]
    if (m[2]) item['suppress-author'] = true
    const prefix = m[1].trim()
    if (prefix) item.prefix = JA.test(prefix.slice(-1)) ? prefix : `${prefix} `
    items.push(item)
  }
  return items
}

function findCitations(text) {
  const found = []
  for (const m of text.matchAll(CITE)) {
    const items = parseCluster(m[1])
    if (items) found.push({ index: m.index, raw: m[0], items })
  }
  return found
}

const blank = (s) => s.replace(/[^\n]/g, ' ')

// コード、コメント（発表者ノート）を同じ長さの空白にする
function mask(src) {
  let out = src.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?=\r?\n|$)/, blank)
  out = out.replace(/<!--[\s\S]*?-->/g, blank)
  out = out.replace(/^([ \t>]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t>]*\2[`~]*[ \t]*$|$(?![\s\S]))/gm, blank)
  return out.replace(/(?<!`)(`+)(?!`)([^\n]*?[^`\n])\1(?!`)/g, blank)
}

// 引用のつもりで書かれたが、解釈できないもの
const unparsedCitations = (src) => [...mask(src).matchAll(CITE)].filter((m) => !parseCluster(m[1]) && /(^|[\s;-])@[\p{L}\p{N}_{]/u.test(m[1])).map((m) => ({ index: m.index, raw: m[0] }))

const sourceCitations = (src) => findCitations(mask(src))

function frontMatter(src) {
  const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/)
  if (!m) return { raw: '', data: {} }
  try {
    const data = yaml.load(m[1], { schema: yaml.FAILSAFE_SCHEMA })
    return { raw: m[1], data: data && typeof data === 'object' ? data : {} }
  } catch { return { raw: m[1], data: {} } }
}
const isMarp = (src) => String(frontMatter(src).data.marp) === 'true'

function nociteKeys(src) {
  const v = frontMatter(src).data.nocite
  const text = Array.isArray(v) ? v.join(', ') : String(v ?? '')
  return [...text.matchAll(/@(?:\{([^}]+)\}|([^\s,;@{}\]]+))/g)].map((m) => m[1] || m[2])
}

const citedKeys = (src) => [...new Set([...sourceCitations(src).flatMap((c) => c.items.map((i) => i.id)), ...nociteKeys(src)])]

const decode = (s) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
const toText = (html) => decode(html.replace(/<[^>]+>/g, ''))

const URL_RE = /https?:\/\/[^\s<>"。、」』］）]+/g
function escapeMd(s) {
  const esc = (t) => t
    .replace(/&(?=#?\w+;)/g, '&amp;').replace(/\\/g, '\\\\').replace(/([*`])/g, '\\$1').replace(/</g, '&lt;')
    .replace(/(^|[^\p{L}\p{N}])_|_(?=[^\p{L}\p{N}]|$)/gu, (m) => m.replace('_', '\\_'))
    .replace(/\](?=[(:[])/g, '\\]')
  let out = ''
  let at = 0
  for (const m of s.matchAll(URL_RE)) {
    const next = s[m.index + m[0].length]
    out += esc(s.slice(at, m.index)) + (next && next > '\x7f' ? `<${m[0]}>` : m[0]) // 直後が全角文字だとリンクに巻き込まれる
    at = m.index + m[0].length
  }
  return out + esc(s.slice(at))
}

// citeprocのHTMLをMarkdownにする（斜体・太字・上付き・下付きだけを残す）
function toMarkdown(html) {
  const parts = html.replace(/(<div class="csl-left-margin">)([\s\S]*?)<\/div>\s*/g, '$2 ').replace(/<\/?(?!\/?(?:i|b|sup|sub)>)[a-z][^>]*>/gi, '').split(/(<\/?(?:i|b|sup|sub)>)/)
  let out = ''
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]
    const tag = p.match(/^<(\/?)(i|b|sup|sub)>$/)
    if (!tag) { out += escapeMd(decode(p)); continue }
    if (tag[2] === 'i' && !tag[1] && parts[i + 2] === '</i>') {
      const inner = decode(parts[i + 1])
      const before = decode(parts.slice(0, i).join('').replace(/<[^>]+>/g, '')).slice(-1)
      const after = decode((parts[i + 3] || '')).slice(0, 1)
      const word = (c) => c && /[\p{L}\p{N}]/u.test(c)
      const edge = (c) => /[\p{P}\p{S}\s]/u.test(c)
      // Markdownの * が強調と認識されない位置では <i> を使う
      const safe = inner && !(edge(inner[0]) && word(before)) && !(edge(inner.slice(-1)) && word(after)) && !/^\s|\s$/.test(inner)
      out += safe ? `*${escapeMd(inner)}*` : `<i>${escapeMd(inner)}</i>`
      i += 2
      continue
    }
    out += p
  }
  return out.trim()
}

const listSafe = (s) => s.replace(/^(\d+)([.)])(?=\s)/, '$1\\$2').replace(/^([#+>-])(?=\s)/, '\\$1')
const isJa = (item) => /^ja(-|$)/.test(item.language || '')

// 読み。CSLは annote で並べ替えるため、「その他」欄の Annote: がなければ name-kana: で補う
function reading(item) {
  if (item.annote) return item.annote
  const get = (key) => [...String(item.note || '').matchAll(new RegExp(`^\\s*${key}\\s*:\\s*(.+?)\\s*$`, 'gim'))].map((m) => m[1])
  const annote = get('annote')
  if (annote.length) return annote[0]
  return get('name-kana').map((n) => n.replace(/\s*[,，]\s*/g, ' ')).join('、')
}

// Zoteroの初期設定に合わせ、ページのある記事ではURLを渡さない
function prepare(item) {
  const it = JSON.parse(JSON.stringify(item))
  const kana = isJa(it) && reading(it)
  if (kana) it.annote = kana
  if (/^article-(journal|newspaper|magazine)$/.test(it.type) && it.page && it.URL) { delete it.URL; delete it.accessed }
  return it
}

function createFormatter({ items, style, locales }) {
  const byId = new Map(items.map((i) => [String(i.id), i]))
  const sys = {
    retrieveItem: (id) => prepare(byId.get(id)),
    retrieveLocale: (lang) => (/^ja/.test(lang) ? locales.ja : locales.en),
  }
  let memo = {}
  const api = {
    has: (id) => byId.has(id),
    item: (id) => byId.get(id),
    // clusters: 文書順の引用。extra: 目録だけに載せるキー
    // 引用が変わらない編集では、前回の結果を使う
    format(clusters, extra = []) {
      const key = JSON.stringify([clusters, extra])
      if (memo.key !== key) memo = { key, value: api.compute(clusters, extra) }
      return memo.value
    },
    compute(clusters, extra) {
      const missing = new Set()
      const ok = clusters.map((c) => c.every((i) => byId.has(i.id) || (missing.add(i.id), false)))
      // everyは最初の未登録で止まるので、残りも調べる
      clusters.forEach((c) => c.forEach((i) => byId.has(i.id) || missing.add(i.id)))
      extra.forEach((id) => byId.has(id) || missing.add(id))
      const engine = new CSL.Engine(sys, style)
      const good = clusters.map((c, i) => ({ citationID: `c${i}`, citationItems: c.map((x) => ({ ...x })), properties: { noteIndex: 0 } })).filter((_, i) => ok[i])
      const cited = clusters.flat().map((i) => i.id).filter((id) => byId.has(id))
      const unc = [...new Set([...extra, ...cited])].filter((id) => byId.has(id))
      if (!unc.length) return { texts: clusters.map(() => undefined), missing: [...missing], entries: [] }
      engine.updateUncitedItems(unc)
      const res = new Map((good.length ? engine.rebuildProcessorState(good, 'html', unc) : []).map(([id, , t]) => [id, t]))
      const bib = engine.makeBibliography()
      const entries = bib ? bib[1].map((html, n) => {
        const id = bib[0].entry_ids[n][0]
        return { id, ja: isJa(byId.get(id)), md: listSafe(toMarkdown(html)) }
      }) : []
      return { texts: clusters.map((_, i) => res.get(`c${i}`)), missing: [...missing], entries }
    },
  }
  return api
}

// 整形済みの原稿を作る
function resolveSource(src, formatter) {
  const cites = sourceCitations(src)
  const { texts, missing } = formatter.format(cites.map((c) => c.items), nociteKeys(src))
  let out = ''
  let at = 0
  cites.forEach((c, i) => {
    out += src.slice(at, c.index)
    at = c.index + c.raw.length
    const md = texts[i] ? toMarkdown(texts[i]) : c.raw
    // [1] の直後に半角の括弧などが続くと、リンクと解釈される
    out += texts[i] && /[([:]/.test(src[at] || '') ? md.replace(/\]$/, '\\]') : md
  })
  return { text: out + src.slice(at), missing }
}

// Marpのトークンに含まれる引用を整形する
function transformTokens(tokens, formatter, nocite = []) {
  const slots = []
  const visit = (list) => list.forEach((t) => {
    if (t.type === 'text' || t.type === 'html_block') {
      const text = t.type === 'html_block' ? mask(t.content) : t.content
      const cites = findCitations(text)
      if (cites.length) slots.push({ t, cites })
    }
    if (t.children) visit(t.children)
  })
  visit(tokens)
  if (!slots.length) return tokens
  const { texts } = formatter.format(slots.flatMap((s) => s.cites.map((c) => c.items)), nocite)
  let n = 0
  const replaced = new Map()
  for (const { t, cites } of slots) {
    const block = t.type === 'html_block'
    const pieces = [] // { text } または { html }
    let at = 0
    for (const c of cites) {
      const s = texts[n++]
      pieces.push({ text: t.content.slice(at, c.index), raw: true })
      if (!s) pieces.push({ text: `⚠${c.raw}` })
      else for (const part of s.split(/(<\/?(?:i|b|sup|sub)>)/)) pieces.push(/^<\/?(?:i|b|sup|sub)>$/.test(part) ? { html: part.replace(/^(<\/?)i>/, '$1em>') } : { text: toText(part) })
      at = c.index + c.raw.length
    }
    pieces.push({ text: t.content.slice(at), raw: true })
    if (block) {
      t.content = pieces.map((p) => p.html ?? (p.raw ? p.text : p.text.replace(/&/g, '&amp;').replace(/</g, '&lt;'))).join('')
      continue
    }
    const list = []
    for (const p of pieces) {
      const last = list[list.length - 1]
      if (p.html) list.push(Object.assign(Object.create(Object.getPrototypeOf(t)), t, { type: 'html_inline', content: p.html }))
      else if (last?.type === 'text') last.content += p.text
      else if (p.text) list.push(Object.assign(Object.create(Object.getPrototypeOf(t)), t, { content: p.text }))
    }
    replaced.set(t, list)
  }
  const apply = (list) => {
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].children) apply(list[i].children)
      if (replaced.has(list[i])) list.splice(i, 1, ...replaced.get(list[i]))
    }
  }
  apply(tokens)
  return tokens
}

// 原稿を「---」で区切ったスライドに分ける
function splitSlides(src) {
  const fm = src.match(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/)
  const head = fm ? fm[0].length : 0
  const masked = mask(src)
  const slides = []
  let start = head
  let prevBlank = true
  let pos = head
  let rule = null
  for (const line of masked.slice(head).split(/(?<=\n)/)) {
    const t = line.trim()
    const original = src.slice(pos, pos + line.length).trim()
    if (/^(?:-[ \t]*){3,}$|^(?:\*[ \t]*){3,}$|^(?:_[ \t]*){3,}$/.test(t) && (prevBlank || !t.startsWith('-'))) {
      slides.push({ start, end: pos, rule })
      rule = pos
      start = pos + line.length
    }
    prevBlank = !t && (!original || /-->$/.test(original))
    pos += line.length
  }
  slides.push({ start, end: src.length, rule })
  return slides.map((s) => ({ ...s, auto: new RegExp(`<!--\\s*_class:[^>]*\\b${AUTO_CLASS}\\b[^>]*-->`).test(src.slice(s.start, s.end)) }))
}

const heading = (base, n, total) => (n === 0 ? base : `${base}（続き${total > 2 ? String.fromCodePoint(0x2460 + n - 1) : ''}）`)
const slideMd = (title, entries) => `<!-- _class: bibliography ${AUTO_CLASS} -->\n\n# ${title}\n\n${entries.map((e) => `- ${e}`).join('\n')}\n`

// groups: [{ title, pages: [[md, ...], ...] }]
const bibliographySlides = (groups) => groups.flatMap((g) => g.pages.map((p, n) => slideMd(heading(g.title, n, g.pages.length), p)))

// 和文と欧文がまとまって並ぶときは見出しを分け、混ざるスタイルや番号順のスタイルでは1つにする
function groupEntries(entries, titles, numeric = false) {
  const blocks = entries.filter((e, i) => i === 0 || e.ja !== entries[i - 1].ja).length
  if (entries.length && (numeric || blocks > 2)) return [{ title: titles.all, entries: entries.map((e) => e.md) }]
  const groups = []
  entries.forEach((e, i) => {
    if (i === 0 || e.ja !== entries[i - 1].ja) groups.push({ title: e.ja ? titles.ja : titles.western, entries: [] })
    groups[groups.length - 1].entries.push(e.md)
  })
  return groups
}

const styleInfo = (xml) => ({
  numeric: /citation-format="(numeric|label)"/.test(xml),
  note: /<style[^>]*\bclass="note"/.test(xml),
  dependent: /rel="independent-parent"/.test(xml),
  valid: /<style[\s>]/.test(xml) && (/<citation[\s>]/.test(xml) || /rel="independent-parent"/.test(xml)),
})

// 整形済みの原稿の印。手直しされたかどうかを確かめられるように、内容の指紋も残す
const digest = (s) => require('crypto').createHash('sha256').update(s.replace(/\r\n/g, '\n')).digest('hex').slice(0, 16)
const STAMP = /^cited-(?:from|digest): .*\r?\n/gm
const unstamp = (src) => { const end = src.indexOf('\n---', 3) + 1; return src.slice(0, end).replace(STAMP, '') + src.slice(end) }
function stamp(text, sourceName) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const at = text.indexOf('\n---', 3) + 1
  return `${text.slice(0, at)}cited-from: ${JSON.stringify(sourceName)}${eol}cited-digest: "${digest(text)}"${eol}${text.slice(at)}`
}
function generatedState(src) {
  const { data } = frontMatter(src)
  if (!data['cited-from']) return null
  return { from: String(data['cited-from']), edited: String(data['cited-digest']) !== digest(unstamp(src)) }
}

// 自動生成したスライドだけを置き換える。手書きの目録には触れない
function replaceBibliography(src, slidesMd) {
  const slides = splitSlides(src)
  const eol = src.includes('\r\n') ? '\r\n' : '\n'
  const body = slidesMd.join('\n---\n\n')
  const autos = slides.filter((s) => s.auto)
  let out
  if (!autos.length) {
    if (!slidesMd.length) return src
    out = `${src.replace(/\s*$/, '')}\n\n---\n\n${body}`
  } else {
    out = src
    for (let i = slides.length - 1; i >= 0; i--) {
      const s = slides[i]
      if (!s.auto) continue
      if (s === autos[0] && slidesMd.length) {
        const last = i === slides.length - 1 || slides.slice(i + 1).every((x) => x.auto)
        out = `${out.slice(0, s.start)}\n${body}${last ? '' : '\n'}${out.slice(s.end)}`
      } else {
        const from = s.rule ?? s.start
        out = out.slice(0, from) + out.slice(s.end)
      }
    }
  }
  return eol === '\n' ? out : out.replace(/\r?\n/g, eol)
}

const autoEntries = (src) => splitSlides(src).filter((s) => s.auto)
  .flatMap((s) => src.slice(s.start, s.end).split(/\r?\n/).filter((l) => l.startsWith('- ')).map((l) => l.slice(2)))
function bibliographyState(src, entries) {
  const slides = splitSlides(src).filter((s) => s.auto)
  if (!slides.length) return { exists: false, stale: entries.length > 0 }
  const cur = autoEntries(src)
  return { exists: true, stale: cur.length !== entries.length || cur.some((l, i) => l !== entries[i].md), at: slides[0].start }
}

// 目録が黙って崩れる入力を知らせる
function itemWarnings(item) {
  const w = []
  const names = (item.author || item.editor || [])
  const first = names[0] && (names[0].family || names[0].literal || '')
  if (!isJa(item) && JA.test(`${item.title || ''}${first || ''}`)) w.push('日本語の文献のようですが、「言語」欄が ja ではないため欧文の書式になります')
  if (isJa(item) && /[\u3400-\u9fff]/.test((first || '').slice(0, 1)) && !reading(item)) w.push('読み（「その他」欄の Annote: または name-kana:）がないため、五十音順に並びません')
  return w
}

module.exports = { AUTO_CLASS, parseCluster, findCitations, sourceCitations, unparsedCitations, mask, frontMatter, isMarp, nociteKeys, citedKeys, toText, toMarkdown, createFormatter, resolveSource, styleInfo, stamp, generatedState, transformTokens, splitSlides, groupEntries, bibliographySlides, replaceBibliography, bibliographyState, itemWarnings }
