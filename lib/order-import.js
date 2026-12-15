/**
 * 订单导表导入：卖家中心「订单」→ 导出 → 上传。
 *
 * 导出表里有「联盟达人 / 达人佣金」，可以**实时**判定达人订单（不用等结算）。
 * 流程：存文件 → 调 tools/parse-order-export.py 解析 → 按订单号批量打标。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const IMPORT_DIR = 'order-imports'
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

export function createOrderImport({ dataDir, log = () => {}, store }) {
  const importDir = path.join(dataDir, IMPORT_DIR)
  const scriptPath = fileURLToPath(new URL('../tools/parse-order-export.py', import.meta.url))

  const ensureDir = () => {
    if (!fs.existsSync(importDir)) fs.mkdirSync(importDir, { recursive: true, mode: 0o700 })
  }

  /**
   * 导入后台导出的订单表。
   * @param {string} base64 文件内容（base64，前端读取文件得到）
   * @param {{ fileName?: string }} meta
   */
  async function importFile(base64, meta = {}) {
    if (!base64) return { ok: false, error: '缺少文件内容' }
    ensureDir()
    const fileName = String(meta.fileName || 'orders.xlsx').replace(/[\\/:*?"<>|]/g, '_')
    const source = path.join(importDir, Date.now() + '-' + fileName)
    fs.writeFileSync(source, Buffer.from(base64, 'base64'))

    let parsed = null
    for (const python of PYTHON_CANDIDATES) {
      const result = await runParser(python, scriptPath, source, '')
      if (result.ok && result.result) { parsed = result.result; break }
      if (result.error && /not found|ENOENT|系统找不到/i.test(result.error)) continue
      return { ok: false, error: result.error || '解析失败' }
    }
    if (!parsed) return { ok: false, error: '找不到可用的 Python 解释器（需要 openpyxl 读 xlsx）' }
    if (!parsed.ok) return { ok: false, error: parsed.error || '解析失败', columns: parsed.columns }

    let marked = 0
    let affiliateMarked = 0
    let adMarked = 0
    let creatorMarked = 0
    let contentTypeMarked = 0
    const items = []
    for (const row of parsed.rows || []) {
      const creator = String(row.creator || '').trim()
      const contentType = String(row.contentType || '').trim()
      const affiliate = Number(row.affiliateCommission) !== 0 || creator !== '' || /联盟达人|达人/.test(String(row.affiliateText || ''))
      const ad = Number(row.adFee) !== 0
      // 达人名 / 内容来源即使没佣金也值得存（可能只是佣金为 0 的达人单）
      if (creator || contentType) {
        const changed = typeof store.setOrderAttribution === 'function'
          ? store.setOrderAttribution(row.orderId, { creatorName: creator, contentType })
          : 0
        if (creator) creatorMarked += 1
        if (contentType) contentTypeMarked += 1
        if (changed) marked += 1
      }
      if (!affiliate && !ad) continue
      items.push({ orderId: row.orderId, affiliate, ad })
      if (affiliate) affiliateMarked += 1
      if (ad) adMarked += 1
    }
    if (items.length && typeof store.markOrderFlags === 'function') {
      marked += store.markOrderFlags(items)
    }
    log('[order-import] ' + parsed.total + ' 行，达人 ' + affiliateMarked + ' / 广告 ' + adMarked +
      '，达人名 ' + creatorMarked + ' / 内容来源 ' + contentTypeMarked + '，更新 ' + marked + ' 单')
    try { fs.unlinkSync(source) } catch { /* 保留文件也无妨 */ }
    return {
      ok: true,
      total: parsed.total,
      affiliate: affiliateMarked,
      ad: adMarked,
      matched: marked,
      creators: creatorMarked,
      contentTypes: contentTypeMarked,
      columns: parsed.columns,
    }
  }

  return { importFile }
}
