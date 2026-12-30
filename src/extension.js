'use strict'
const vscode = require('vscode')
const fs = require('fs')
const os = require('os')
const path = require('path')
const crypto = require('crypto')
const core = require('./core')
const { fetchItems } = require('./zotero')
const { measureHtml } = require('./paginate')

const { workspace, window, commands } = vscode
const DEFAULT_STYLE = 'chicago-author-date-ja-mixed-ja-first'
const STYLES_URL = 'https://github.com/kotobuki/csl-ja-mixed/releases/latest'
let assets
let output
const conf = (uri) => workspace.getConfiguration('marpCitations', uri)
const log = (m) => output.appendLine(`${new Date().toLocaleTimeString()} ${m}`)

const fileCache = new Map()
function readCached(file, parse) {
  const { mtimeMs, size } = fs.statSync(file)
  const c = fileCache.get(file)
  if (c && c.mtimeMs === mtimeMs && c.size === size) return c.value
  const value = parse(fs.readFileSync(file, 'utf8'))
  fileCache.set(file, { mtimeMs, size, value })
  return value
}

const baseDir = (doc) => (doc.uri.scheme === 'file' ? path.dirname(doc.uri.fsPath) : workspace.workspaceFolders?.[0]?.uri.fsPath)
function referencesPath(doc) {
  const dir = baseDir(doc)
  return dir && path.resolve(dir, conf(doc.uri).get('references') || 'references.json')
}
function parseItems(text, file) {
  const data = JSON.parse(text)
  if (!Array.isArray(data)) throw new Error(`${path.basename(file)} がCSL JSONの一覧ではありません`)
  return data
}
function readItems(doc) {
  const file = referencesPath(doc)
  if (!file || !fs.existsSync(file)) return []
  return readCached(file, (t) => parseItems(t, file))
}
// 原稿の csl: を優先し、なければ設定を使う
const stylesDir = (doc) => (conf(doc.uri).get('zoteroStyles') || '').trim().replace(/^~(?=[\\/]|$)/, os.homedir()) || path.join(os.homedir(), 'Zotero', 'styles')
function readStyle(doc) {
  const spec = String(core.frontMatter(doc.getText()).data.csl || conf(doc.uri).get('style') || DEFAULT_STYLE).trim()
  const { file, local } = core.locateStyle(spec, { dir: baseDir(doc), stylesDir: stylesDir(doc) })
  if (!fs.existsSync(file)) {
    throw new Error(local ? `引用スタイルのファイル ${file} がありません`
      : `Zoteroに引用スタイル「${spec}」がありません。.csl ファイルをZoteroの「設定」→「引用」で追加してください（和欧混在スタイル集: ${STYLES_URL}）。探した場所: ${file}`)
  }
  const xml = readCached(file, String)
  const info = core.styleInfo(xml)
  if (!info.valid) throw new Error(`${path.basename(file)} はCSLスタイルではありません`)
  if (info.dependent) throw new Error(`${path.basename(file)} は別のスタイルを参照するだけのスタイルなので使えません。参照先のスタイルを指定してください`)
  return { xml, info, file, local }
}

const formatters = new WeakMap()
function formatterFor(doc) {
  if (!core.needsStyle(doc.getText())) return core.PLAIN
  const items = readItems(doc)
  const style = readStyle(doc).xml
  const last = formatters.get(doc)
  if (last && last.items === items && last.style === style) return last.formatter
  const locales = { ja: readCached(path.join(assets, 'locales-ja-JP.xml'), String), en: readCached(path.join(assets, 'locales-en-US.xml'), String) }
  const formatter = core.createFormatter({ items, style, locales })
  formatters.set(doc, { items, style, formatter })
  return formatter
}

// ---- プレビュー ----
const normalize = (s) => s.replace(/[\u2028\u2029]/g, '')
function documentFor(src) {
  const text = normalize(src)
  const active = window.activeTextEditor?.document
  const docs = workspace.textDocuments.filter((d) => d.languageId === 'markdown' && normalize(d.getText()) === text)
  return docs.includes(active) ? active : docs[0]
}
let lastPreviewError = ''
function renderCitations(tokens, src, notes) {
  try {
    if (!core.isMarp(src) || (!notes && !src.includes('@')) || core.generatedState(src)) return tokens
    const doc = documentFor(src)
    if (!doc) return tokens
    const result = core.transformTokens(tokens, formatterFor(doc), core.nociteKeys(src), notes)
    lastPreviewError = ''
    return result
  } catch (e) {
    if (lastPreviewError !== e.message) {
      lastPreviewError = e.message
      log(`プレビュー: ${e.stack}`)
    }
    return tokens
  }
}
// Marp for VS Codeは md.parse を置き換える。どちらの拡張が先に読み込まれても、その結果を受け取れるようにする
function extendMarkdownIt(md) {
  let inner = md.parse
  let depth = 0
  const outer = function (src, env) {
    depth++
    try {
      const parse = (s, e) => inner.call(this, s, e)
      if (depth > 1 || core.generatedState(src)) return parse(src, env)
      let parsed
      try { parsed = core.parsePreview(parse, src, env) } catch (e) { log(`プレビュー: ${e.stack}`); parsed = { tokens: parse(src, env) } }
      return renderCitations(parsed.tokens, src, parsed.notes)
    } finally { depth-- }
  }
  Object.defineProperty(md, 'parse', { configurable: true, enumerable: true, get: () => outer, set: (f) => { inner = f } })
  return md
}
const refreshPreview = () => commands.executeCommand('markdown.preview.refresh')

// ---- Zoteroからの取り込み ----
const notFound = new Map()
let queue = Promise.resolve()
function importKeys(doc, keys, { force = false } = {}) {
  const job = queue.then(async () => {
    const file = referencesPath(doc)
    if (!file) return { added: 0, changed: 0, failed: {} }
    const have = new Set(readItems(doc).map((i) => String(i.id)))
    const want = keys.filter((k) => force || (!have.has(k) && !notFound.has(k)))
    if (!want.length) return { added: 0, changed: 0, failed: {} }
    const { items, failed } = await fetchItems(conf(doc.uri).get('zoteroUrl'), want)
    want.forEach((k) => notFound.delete(k))
    Object.entries(failed).forEach(([k, v]) => { notFound.set(k, v); log(`${k}: ${v}`) })
    let changed = 0
    if (items.length) {
      // 書き込む直前に読み直し、ほかの文献は残す
      const current = fs.existsSync(file) ? parseItems(fs.readFileSync(file, 'utf8'), file) : []
      const merged = new Map(current.map((i) => [String(i.id), i]))
      for (const i of items) {
        if (JSON.stringify(merged.get(i.id)) !== JSON.stringify(i)) changed++
        merged.set(i.id, i)
      }
      if (changed) {
        const sorted = [...merged.values()].sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1))
        const tmp = `${file}.${process.pid}.tmp`
        fs.writeFileSync(tmp, `${JSON.stringify(sorted, null, 2)}\n`)
        fs.renameSync(tmp, file)
      }
      log(`${items.length}件を確認し、${changed}件を ${path.basename(file)} に反映しました`)
    }
    return { added: items.length, changed, failed }
  })
  queue = job.catch(() => {})
  return job
}

// ---- 問題の表示 ----
let diagnostics
const isTarget = (doc) => doc && doc.languageId === 'markdown' && doc.uri.scheme === 'file' && core.isMarp(doc.getText()) && !core.generatedState(doc.getText())
const titles = (doc) => ({ ja: conf(doc.uri).get('headingJa'), western: conf(doc.uri).get('headingWestern'), all: conf(doc.uri).get('headingAll') })
function formatDoc(doc) {
  const src = doc.getText()
  const cites = core.sourceCitations(src)
  return { src, cites, unparsed: core.unparsedCitations(src), ...formatterFor(doc).format(cites.map((c) => c.items), core.nociteKeys(src)) }
}
function check(doc) {
  if (!isTarget(doc)) { diagnostics.delete(doc.uri); return }
  const list = []
  const add = (range, message, severity) => { const d = new vscode.Diagnostic(range, message, severity); d.source = 'Marp引用'; list.push(d) }
  const S = vscode.DiagnosticSeverity
  const cslLine = () => { const m = doc.getText().match(/^csl:.*$/m); return m ? new vscode.Range(doc.positionAt(m.index), doc.positionAt(m.index + m[0].length)) : new vscode.Range(0, 0, 0, 3) }
  try {
    const { src, cites, missing, entries, unparsed } = formatDoc(doc)
    unparsed.forEach((c) => add(new vscode.Range(doc.positionAt(c.index), doc.positionAt(c.index + c.raw.length)), '引用として読み取れません。HTMLのタグや注の記号は角括弧の外に置いてください', S.Error))
    const f = formatterFor(doc)
    const info = cites.length ? readStyle(doc).info : {}
    if (info.note || core.hasNotes(src)) {
      core.noteWarnings(src, f, core.nociteKeys(src)).forEach((w) => add(new vscode.Range(doc.positionAt(w.start), doc.positionAt(w.end)), w.message, S.Warning))
      if (info.note && !/<!--\s*_class:[^>]*\bbibliography\b/.test(src)) add(cslLine(), '注には短縮形だけが出ます。「参考文献スライドを更新」を実行して、完全な書誌を目録に載せてください', S.Warning)
    }
    const warned = new Set()
    for (const c of cites) {
      const range = new vscode.Range(doc.positionAt(c.index), doc.positionAt(c.index + c.raw.length))
      for (const { id } of c.items) {
        if (!f.has(id)) add(range, `${id} の文献データがありません（${notFound.get(id) ? 'Zoteroで見つかりません' : 'Zoteroを起動して「文献データをZoteroから取り直す」を実行してください'}）`, S.Error)
        else if (!warned.has(id)) { warned.add(id); core.itemWarnings(f.item(id), info).forEach((w) => add(range, `${id}: ${w}`, S.Warning)) }
      }
    }
    const inText = new Set(cites.flatMap((c) => c.items.map((i) => i.id)))
    missing.filter((k) => !inText.has(k)).forEach((k) => add(new vscode.Range(0, 0, 0, 3), `nociteの ${k} の文献データがありません`, S.Error))
    const st = core.bibliographyState(src, entries)
    if (st.exists && st.stale) {
      const at = doc.positionAt(src.indexOf('<!--', st.at))
      add(doc.lineAt(at.line).range, '参考文献スライドが本文の引用と一致していません。「参考文献スライドを更新」を実行してください', S.Warning)
    }
  } catch (e) { add(cslLine(), `引用を整形できません: ${e.message}`, S.Error) }
  diagnostics.set(doc.uri, list)
}
// 使っているスタイルの場所と更新日を、ステータスバーに出す
let status
function showStyle() {
  // プレビューを操作している間は activeTextEditor がないので、見えている原稿を使う
  const doc = window.activeTextEditor ? window.activeTextEditor.document : window.visibleTextEditors.map((e) => e.document).find(isTarget)
  if (!isTarget(doc)) { status.hide(); return }
  try {
    const { file, local, info } = readStyle(doc)
    status.text = `$(book) ${path.basename(file, '.csl')}（${local ? '原稿側のファイル' : 'Zotero'}${info.updated ? `、${info.updated}版` : ''}）`
    status.tooltip = `引用スタイル: ${file}`
  } catch (e) {
    status.text = '$(warning) 引用スタイルを使えません'
    status.tooltip = e.message
  }
  status.show()
}
const timers = new Map()
function schedule(doc, delay = 700) {
  if (!isTarget(doc)) { diagnostics.delete(doc.uri); return }
  const key = doc.uri.toString()
  clearTimeout(timers.get(key))
  timers.set(key, setTimeout(async () => {
    timers.delete(key)
    try {
      const { added } = await importKeys(doc, core.citedKeys(doc.getText()))
      if (added) refreshPreview()
    } catch (e) { log(`Zotero: ${e.message}`) }
    if (!doc.isClosed) check(doc)
    showStyle()
  }, delay))
}

// ---- 参考文献スライド ----
async function loadThemes(doc) {
  const list = workspace.getConfiguration('markdown.marp', doc.uri).get('themes') || []
  const root = workspace.getWorkspaceFolder(doc.uri)?.uri.fsPath || baseDir(doc)
  const css = []
  for (const t of list) {
    try {
      css.push(/^https?:/.test(t) ? await (await fetch(t)).text() : fs.readFileSync(path.resolve(root, t), 'utf8'))
    } catch (e) { log(`テーマ ${t} を読めません: ${e.message}`) }
  }
  return css
}
async function measure(doc, groups) {
  const nonce = crypto.randomBytes(16).toString('hex')
  const html = measureHtml({ groups, themes: await loadThemes(doc), frontMatterRaw: core.frontMatter(doc.getText()).raw, nonce })
  const panel = window.createWebviewPanel('marpCitationsMeasure', '参考文献を分割中', { viewColumn: vscode.ViewColumn.Active, preserveFocus: true }, { enableScripts: true, localResourceRoots: [] })
  let timer
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('高さを測れませんでした')), 15000)
      panel.webview.onDidReceiveMessage((m) => (m.error ? reject(new Error(m.error)) : resolve(m)))
      panel.onDidDispose(() => reject(new Error('分割の画面が閉じられました')))
      panel.webview.html = html
    })
  } finally { clearTimeout(timer); panel.dispose() }
}
async function paginate(doc, entries) {
  const groups = core.groupEntries(entries, titles(doc), readStyle(doc).info.split)
  let per = conf(doc.uri).get('itemsPerSlide')
  if (!per && groups.length) {
    try {
      const { pages, tooTall } = await measure(doc, groups)
      if (tooTall) window.showWarningMessage(`1枚に収まらない長さの文献が${tooTall}件あります。`)
      return groups.map((g, i) => ({ title: g.title, pages: pages[i].map((p) => p.map((n) => g.entries[n])) }))
    } catch (e) {
      log(`分割: ${e.stack}`)
      window.showWarningMessage(`${e.message}。1枚10件で分割したので、はみ出しがないか確認してください。`)
      per = 10
    }
  }
  return groups.map((g) => ({ title: g.title, pages: Array.from({ length: Math.ceil(g.entries.length / per) }, (_, i) => g.entries.slice(i * per, (i + 1) * per)) }))
}
// 目録や整形済みの原稿を作る前に、引用した文献をZoteroの最新の内容にする
async function sync(doc) {
  try {
    const { changed, failed } = await importKeys(doc, core.citedKeys(doc.getText()), { force: true })
    if (changed) refreshPreview()
    const have = formatterFor(doc)
    const kept = Object.keys(failed).filter((k) => have.has(k))
    if (kept.length) window.showWarningMessage(`Zoteroで見つからないため、保存済みのデータを使いました: ${kept.join(', ')}`)
  } catch (e) {
    log(`Zotero: ${e.message}`)
    window.showWarningMessage('Zoteroに接続できないため、保存済みの文献データを使いました。')
  }
  return formatDoc(doc)
}
const missingMessage = (list) => `整形できない引用があります: ${list.join(', ')}`

async function updateBibliography(doc, fetch = true) {
  const { entries, missing: noData, unparsed } = fetch ? await sync(doc) : formatDoc(doc)
  const missing = [...noData, ...unparsed.map((c) => c.raw)]
  if (fetch && missing.length) {
    const go = 'これを除いて更新'
    if (await window.showWarningMessage(missingMessage(missing), { modal: true, detail: '更新すると、これらは目録に載りません。' }, go) !== go) return false
  }
  const version = doc.version
  const groups = await paginate(doc, entries)
  if (doc.version !== version) throw new Error('更新中に原稿が変わりました。もう一度実行してください')
  const src = doc.getText()
  const next = core.replaceBibliography(src, core.bibliographySlides(groups))
  if (next !== src) {
    let a = 0
    while (a < src.length && src[a] === next[a]) a++
    let b = 0
    while (b < src.length - a && b < next.length - a && src[src.length - 1 - b] === next[next.length - 1 - b]) b++
    const edit = new vscode.WorkspaceEdit()
    edit.replace(doc.uri, new vscode.Range(doc.positionAt(a), doc.positionAt(src.length - b)), next.slice(a, next.length - b))
    if (!await workspace.applyEdit(edit)) throw new Error('原稿を書き換えられませんでした')
  }
  const n = groups.reduce((s, g) => s + g.pages.length, 0)
  window.showInformationMessage(`参考文献スライドを更新しました（${entries.length}件、${n}枚）。`)
  check(doc)
  return true
}

// 引用を整形した原稿を別のファイルに作って開く。書き出しはMarp for VS Codeに任せる
async function createCited(doc) {
  const { entries, missing: noData, unparsed } = await sync(doc)
  const missing = [...noData, ...unparsed.map((c) => c.raw)]
  if (missing.length) {
    const go = 'このまま作成'
    if (await window.showWarningMessage(missingMessage(missing), { modal: true, detail: 'このまま作成すると、キーがスライドに残ります。' }, go) !== go) return
  }
  if (core.bibliographyState(doc.getText(), entries).stale) {
    const update = '目録を更新して作成'
    const as = '更新せずに作成'
    const a = await window.showWarningMessage('参考文献スライドが本文の引用と一致していません。', { modal: true }, update, as)
    if (!a || (a === update && !await updateBibliography(doc, false))) return
  }
  const name = path.basename(doc.uri.fsPath)
  const file = path.join(baseDir(doc), `${name.replace(/\.[^.]+$/, '')}-cited.md`)
  const open = workspace.textDocuments.find((d) => d.uri.fsPath === file)
  if (fs.existsSync(file)) {
    const state = core.generatedState(open ? open.getText() : fs.readFileSync(file, 'utf8'))
    if (!state) throw new Error(`${path.basename(file)} という別のファイルがあるため、作成できません`)
    if (state.edited) {
      const go = '上書き'
      if (await window.showWarningMessage(`${path.basename(file)} は手直しされています。上書きしますか？`, { modal: true, detail: '手直しした内容は失われます。残すには、先に別の名前で保存してください。' }, go) !== go) return
    }
  }
  const text = core.stamp(core.resolveSource(doc.getText(), formatterFor(doc)).text, name)
  if (open) {
    const edit = new vscode.WorkspaceEdit()
    edit.replace(open.uri, new vscode.Range(open.positionAt(0), open.positionAt(open.getText().length)), text)
    if (!await workspace.applyEdit(edit) || !await open.save()) throw new Error(`${path.basename(file)} を保存できませんでした`)
  } else fs.writeFileSync(file, text)
  await window.showTextDocument(await workspace.openTextDocument(file), { preview: false })
  window.showInformationMessage(`${path.basename(file)} を作りました。Marp for VS Codeの「Export Slide Deck...」で、PDF、PowerPoint、HTMLに書き出せます。`)
}

// 同じ文献データを使う原稿のうち、目録の更新が必要なもの
function staleDecks(doc) {
  const file = referencesPath(doc)
  const names = []
  for (const f of fs.readdirSync(baseDir(doc)).filter((n) => /\.md$/i.test(n))) {
    try {
      const full = path.join(baseDir(doc), f)
      const open = workspace.textDocuments.find((d) => d.uri.fsPath === full)
      const text = open ? '' : fs.readFileSync(full, 'utf8')
      const d = open || { uri: vscode.Uri.file(full), languageId: 'markdown', getText: () => text }
      if (!isTarget(d) || referencesPath(d) !== file) continue
      const { src, entries } = formatDoc(d)
      const st = core.bibliographyState(src, entries)
      if (st.exists && st.stale) names.push(f)
    } catch (e) { log(`${f}: ${e.message}`) }
  }
  return names
}

// 共有している文献データをすべて取り直す
async function refreshReferences(doc) {
  const keys = [...new Set([...readItems(doc).map((i) => String(i.id)), ...core.citedKeys(doc.getText())])]
  if (!keys.length) return window.showInformationMessage('文献データも引用もありません。')
  notFound.clear()
  const { added, changed, failed } = await importKeys(doc, keys, { force: true })
  refreshPreview()
  workspace.textDocuments.forEach(check)
  const bad = Object.keys(failed)
  const stale = staleDecks(doc)
  const message = [`${added}件を確認し、${changed}件を更新しました。`,
    bad.length ? `Zoteroで見つからないキー: ${bad.join(', ')}。` : '',
    stale.length ? `参考文献スライドの更新が必要な原稿: ${stale.join(', ')}。` : ''].join('')
  if (bad.length || stale.length) window.showWarningMessage(message)
  else window.showInformationMessage(message)
}

function register(name, title, fn) {
  return commands.registerCommand(`marpCitations.${name}`, async () => {
    const doc = window.activeTextEditor?.document
    const made = doc && core.isMarp(doc.getText()) && core.generatedState(doc.getText())
    if (made) return window.showWarningMessage(`これは整形済みの原稿です。元の原稿 ${made.from} を開いて実行してください。`)
    if (!isTarget(doc)) return window.showWarningMessage('保存済みのMarpの原稿（marp: true）を開いて実行してください。')
    try {
      return await window.withProgress({ location: vscode.ProgressLocation.Window, title }, () => fn(doc))
    } catch (e) {
      log(`${name}: ${e.stack}`)
      const hint = e.code === 'ECONNREFUSED' ? 'Zoteroに接続できません。ZoteroとBetter BibTeXが動いているか確認してください' : e.message
      window.showErrorMessage(`${title}: ${hint}`)
    }
  })
}

exports.activate = (ctx) => {
  assets = path.join(ctx.extensionPath, 'assets')
  output = window.createOutputChannel('Marp引用')
  diagnostics = vscode.languages.createDiagnosticCollection('marp-citations')
  status = window.createStatusBarItem('marpCitations.style', vscode.StatusBarAlignment.Right, 90)
  status.name = 'Marp引用: 引用スタイル'
  ctx.subscriptions.push(output, diagnostics, status,
    window.onDidChangeActiveTextEditor(() => showStyle()),
    register('updateBibliography', '参考文献スライドを更新', updateBibliography),
    register('createCited', '書き出し用のマークダウンファイルを作成する', createCited),
    register('refreshReferences', '文献データをZoteroから取り直す', refreshReferences),
    workspace.onDidOpenTextDocument((d) => schedule(d, 100)),
    workspace.onDidChangeTextDocument((e) => schedule(e.document)),
    workspace.onDidCloseTextDocument((d) => diagnostics.delete(d.uri)),
    workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration('marpCitations')) { refreshPreview(); workspace.textDocuments.forEach((d) => schedule(d, 100)) } }))
  workspace.textDocuments.forEach((d) => schedule(d, 100))
  return { extendMarkdownIt }
}
