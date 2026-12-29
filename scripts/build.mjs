// 拡張機能を1つのファイルにまとめ、含まれるパッケージのライセンスを書き出す
import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'

const result = await build({
  entryPoints: ['src/extension.js'], outfile: 'dist/extension.js', bundle: true, platform: 'node', format: 'cjs',
  external: ['vscode'], minify: true, metafile: true, logLevel: 'warning',
})

const packages = new Map()
for (const input of Object.keys(result.metafile.inputs)) {
  const m = input.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)
  if (m) packages.set(m[1], JSON.parse(fs.readFileSync(path.join(m[1], 'package.json'), 'utf8')))
}
const missing = []
const sections = [...packages].sort(([a], [b]) => (a < b ? -1 : 1)).map(([dir, pkg]) => {
  const files = fs.readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f) && fs.statSync(path.join(dir, f)).isFile())
  if (!files.length) missing.push(pkg.name)
  const license = typeof pkg.license === 'string' ? pkg.license : JSON.stringify(pkg.license ?? pkg.licenses ?? '不明')
  const text = files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8').trim()).join('\n\n')
  return `${'='.repeat(72)}\n${pkg.name} ${pkg.version}（${license}）\n${'='.repeat(72)}\n\n${text || '（パッケージにライセンスの本文はありません）'}\n`
})
fs.writeFileSync('dist/THIRD_PARTY_LICENSES.txt', sections.join('\n'))
console.log(`dist/extension.js を作りました（${packages.size}パッケージ）`)
if (missing.length) console.log(`ライセンスの本文がないパッケージ: ${missing.join(', ')}`)
