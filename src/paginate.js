'use strict'
const { Marp } = require('@marp-team/marp-core')
const { bibliographySlides } = require('./core')

// 見出しごとに全件を1枚に入れたスライドを作る。画面側で1件ずつ詰め直して高さを測る
function measureHtml({ groups, themes, frontMatterRaw, nonce }) {
  const marp = new Marp({ script: false, math: false })
  for (const css of themes) { try { marp.themeSet.add(css) } catch { /* テーマでないCSSは無視 */ } }
  const md = `---\n${frontMatterRaw}\n---\n\n${bibliographySlides(groups.map((g) => ({ title: `${g.title}（続き①）`, pages: [g.entries] }))).join('\n---\n\n')}`
  const { html, css } = marp.render(md)
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline' https:; font-src https: data:; script-src 'nonce-${nonce}';">
<style>${css}</style></head><body><p>参考文献の高さを測っています…</p>${html}
<script nonce="${nonce}">(${browserPaginate})()</script></body></html>`
}

/* c8 ignore start: 画面の中で動く */
function browserPaginate() {
  /* global document, getComputedStyle, acquireVsCodeApi, window */
  const run = async () => {
    try { await document.fonts.ready } catch { /* 続行 */ }
    const result = []
    let tooTall = 0
    for (const sec of document.querySelectorAll('section')) {
      const ul = sec.querySelector('ul')
      const items = [...ul.children]
      const box = sec.getBoundingClientRect()
      const scale = box.height / sec.offsetHeight
      const limit = box.bottom - parseFloat(getComputedStyle(sec).paddingBottom) * scale
      items.forEach((i) => i.remove())
      const pages = [[]]
      items.forEach((li, n) => {
        ul.append(li)
        if (li.getBoundingClientRect().bottom > limit + 0.5) {
          if (pages[pages.length - 1].length) {
            ul.replaceChildren(li)
            pages.push([])
            if (li.getBoundingClientRect().bottom > limit + 0.5) tooTall++
          } else tooTall++
        }
        pages[pages.length - 1].push(n)
      })
      result.push(pages)
    }
    return { pages: result, tooTall }
  }
  const post = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : { postMessage: (m) => { window.__result = m } }
  run().then((r) => post.postMessage(r), (e) => post.postMessage({ error: String(e) }))
}
/* c8 ignore stop */
module.exports = { measureHtml }
