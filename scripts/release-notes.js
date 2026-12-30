// CHANGELOG.md から、指定した版の項目を取り出す。リリースの説明に使う
const fs = require('fs')
const path = require('path')

const version = process.argv[2]
const log = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8')
const section = log.split(/^## /m).slice(1).find((s) => s.startsWith(`${version}（`))
const heading = section?.split('\n', 1)[0]
const body = section?.slice(heading.length).trim()
if (!body || !/（\d{4}-\d{2}-\d{2}）/.test(heading)) {
  console.error(`::error::CHANGELOG.md に、公開日の入った ${version} の項目がありません。`)
  process.exit(1)
}
console.log(body)
