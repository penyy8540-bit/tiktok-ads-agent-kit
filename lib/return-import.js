/**
 * 售后导出表导入：卖家中心「管理退货」→ 导出 → 上传。
 *
 * Open API 不返回「客户备注」和「凭证图片」，但卖家中心导出的表里有。
 * 用户自己导出（官方功能，零违规），我们解析后按订单号合并进本地售后单。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const IMPORT_DIR = 'return-imports'
const PYTHON_CANDIDATES = [
  ...(process.env.PYTHON_PATH ? [process.env.PYTHON_PATH] : []),
  path.join(os.homedir(), '.dsh', 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'python', 'python.exe'),
  'python3',
  'python',
]

const runParser = (python, script, source, target) =>
  new Promise((resolve) => {
    const child = spawn(python, ['-X', 'utf8', script, source, target], { windowsHide: true })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => { stdout += String(chunk) })
    child.stderr.on('data', (chunk) => { stderr += String(chunk) })
    child.on('error', (error) => resolve({ ok: false, error: error.message }))
    child.on('close', (code) => {
      if (code !== 0) return resolve({ ok: false, error: stderr.trim() || ('解析进程退出码 ' + code) })
      try {
        resolve({ ok: true, result: JSON.parse(stdout.trim().split('\n').pop()) })
      } catch {
        resolve({ ok: false, error: '解析输出不是合法 JSON' })
      }
    })
  })

export function createReturnImport({ dataDir, log = () => {}, store }) {
  const importDir = path.join(dataDir, IMPORT_DIR)
  const scriptPath = fileURLToPath(new URL('../tools/parse-return-export.py', import.meta.url))

  const ensureDir = () => {
    if (!fs.existsSync(importDir)) fs.mkdirSync(importDir, { recursive: true, mode: 0o700 })
  }

  /**
   * 导入卖家中心导出的售后表。
   * @param {string} base64 文件内容
   * @param {{ fileName?: string }} meta
   */
  async function importFile(base64, meta = {}) {
    if (!base64) return { ok: false, error: '缺少文件内容' }
    ensureDir()
    const fileName = String(meta.fileName || 'returns.xlsx').replace(/[\\/:*?"<>|]/g, '_')
    const source = path.join(importDir, Date.now() + '-' + fileName)
    fs.writeFileSync(source, Buffer.from(base64, 'base64'))

    let parsed = null
    for (const python of PYTHON_CANDIDATES) {
      const output = path.join(importDir, 'parsed-' + Date.now() + '.json')
      const run = await runParser(python, scriptPath, source, output)
      if (run.ok && fs.existsSync(output)) {
        try {
          parsed = JSON.parse(fs.readFileSync(output, 'utf8'))
          fs.rmSync(output, { force: true })
          break
        } catch { /* 试下一个解释器 */ }
      }
    }
    if (!parsed || !parsed.ok) {
      return { ok: false, error: (parsed && parsed.error) || '解析失败（没找到可用的 Python / openpyxl）', headers: parsed && parsed.headers }
    }

    // 按订单号/售后单号合并进本地售后单
    let noteApplied = 0
    let imageApplied = 0
    const missing = []
    for (const row of parsed.rows || []) {
      if (!row.orderId && !row.returnId) continue
      const changed = store.saveReturnEvidenceByOrderOrReturn(row.orderId, row.returnId, row.images || [], row.note || '')
      if (changed > 0) {
        if (String(row.note || '').trim()) noteApplied += 1
        if ((row.images || []).length) imageApplied += 1
      } else {
        missing.push(row.orderId || row.returnId)
      }
    }
    log('[return-import] 解析 ' + (parsed.total || 0) + ' 行，写入备注 ' + noteApplied + ' 条，图片 ' + imageApplied + ' 条')
    return {
      ok: true,
      total: parsed.total || 0,
      withNote: parsed.withNote || 0,
      withImage: parsed.withImage || 0,
      noteApplied,
      imageApplied,
      unmatched: missing.slice(0, 20),
      unmatchedCount: missing.length,
      headers: parsed.headers || [],
      columns: parsed.columns || {},
    }
  }

  return { importFile }
}
