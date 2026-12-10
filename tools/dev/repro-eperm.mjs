import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tiktok-ads-repro-'))
console.log('temp dir:', dir)
const { pathToFileURL } = await import('node:url')
const modulePath = pathToFileURL(path.resolve('lib/index.js')).href
const module = await import(modulePath)
const registrations = []
const context = { tools: { register: (definition) => registrations.push(definition) }, effect: () => {}, logger: { info() {}, warn() {}, error() {} }, on: () => {} }
try {
  module.apply(context, { dataDir: dir, proxy: 'off', dashboardEnabled: false })
  console.log('apply ok, 注册工具数:', registrations.length)
} catch (error) {
  console.log('apply 失败:', error.message)
}

function listAll(root) {
  const out = []
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      out.push(full)
      if (entry.isDirectory()) walk(full)
    }
  }
  try { walk(root) } catch (error) { console.log('walk err', error.message) }
  return out
}
console.log('目录内容:')
for (const file of listAll(dir)) console.log('  ', path.relative(dir, file))

try {
  fs.rmSync(dir, { recursive: true, force: true })
  console.log('删除成功')
} catch (error) {
  console.log('删除失败:', error.code, error.message.slice(0, 160))
  // 逐个文件试删，找出被占用的
  for (const file of listAll(dir)) {
    try { fs.rmSync(file, { recursive: false, force: true }) } catch (e) { console.log('  占用:', path.relative(dir, file), e.code) }
  }
}
