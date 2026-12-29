'use strict'
const http = require('http')
const https = require('https')

function rpc(url, method, params, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }))
    const u = new URL(url)
    const req = (u.protocol === 'https:' ? https : http).request(u, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': body.length }, timeout }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let r
        try { r = JSON.parse(text) } catch { return reject(new Error(`Better BibTeXの応答を読めません（HTTP ${res.statusCode}）`)) }
        if (r.error) return reject(Object.assign(new Error(r.error.message), { rpc: true }))
        resolve(r.result)
      })
      res.on('error', reject)
    })
    req.on('timeout', () => req.destroy(new Error('Zoteroが応答しません')))
    req.on('error', reject)
    req.end(body)
  })
}

const parse = (result) => {
  const text = Array.isArray(result) ? result[result.length - 1] : result
  const data = typeof text === 'string' ? JSON.parse(text) : text
  return (Array.isArray(data) ? data : data.items || []).map((i) => ({ ...i, id: String(i['citation-key'] || i.id) }))
}

// 見つからないキーが1つでもあると全体が失敗するため、それを除いて取り直す。どれか分からなければ1件ずつ試す
async function fetchItems(url, keys) {
  const get = (k) => rpc(url, 'item.export', [k, 'Better CSL JSON'], 60000).then(parse)
  const failed = {}
  let rest = keys
  for (let round = 0; round < 3 && rest.length; round++) {
    try { return { items: await get(rest), failed } } catch (e) {
      if (!e.rpc) throw e
      const named = new Set([...e.message.matchAll(/(?:not found|duplicates found): (.+)/g)].flatMap((m) => m[1].split(', ')))
      const bad = rest.filter((k) => named.has(k))
      if (!bad.length) break
      bad.forEach((k) => { failed[k] = e.message })
      rest = rest.filter((k) => !named.has(k))
    }
  }
  const items = []
  for (const k of rest) {
    try { items.push(...await get([k])) } catch (e) {
      if (!e.rpc) throw e
      failed[k] = e.message
    }
  }
  return { items, failed }
}
module.exports = { fetchItems }
