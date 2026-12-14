/**
 * 利润日报导入：读网络共享或本地的「TikTok日报表_结果.xlsx」，
 * 解析「数据源表」后写入 profit.db。
 *
 * 路径默认指向公司共享盘的历史日报目录，可在 settings.profitReportDir 覆盖。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const PYTHON_CANDIDATES = [
  ...(process.env.PYTHON_PATH ? [process.env.PYTHON_PATH] : []),
  path.join(os.homedir(), '.dsh', 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'python', 'python.exe'),
  'python3',
  'python',
]

// 默认不写死任何路径：在「利润看板」里点「设置目录」，或在 settings.profitReportDir 配置
export const DEFAULT_REPORT_DIR = ''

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

export function createProfitImport({ dataDir, log = () => {}, store }) {
  const workDir = path.join(dataDir, 'profit-imports')
  const scriptPath = fileURLToPath(new URL('../tools/parse-profit-report.py', import.meta.url))

  const ensureDir = () => {
    if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true, mode: 0o700 })
  }

  /** 列出目录里的日报表文件（网络共享也能读，失败返回空数组） */
  function listReportFiles(dir) {
    const root = String(dir || '').trim()
    if (!root) return { dir: '', files: [] }
    try {
      const files = []
      const walk = (current, depth) => {
        if (depth > 2) return
        for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
          const full = path.join(current, entry.name)
          if (entry.isDirectory()) { walk(full, depth + 1); continue }
          // Excel 打开文件时会生成 ~$xxx.xlsx 锁文件（0 字节），必须排除
          if (entry.name.startsWith('~$')) continue
          if (!/\.(xlsx|xlsm)$/i.test(entry.name)) continue
          let stat = null
          try { stat = fs.statSync(full) } catch { continue }
          files.push({ path: full, name: entry.name, size: stat.size, mtime: stat.mtimeMs })
        }
      }
      walk(root, 0)
      files.sort((a, b) => b.mtime - a.mtime)
      return { dir: root, files }
    } catch (error) {
      return { dir: root, files: [], error: String(error.message || error).slice(0, 200) }
    }
  }

  /** 解析并入库一个文件 */
  async function importFile(source, meta = {}) {
    const filePath = String(source || '').trim()
    if (!filePath) return { ok: false, error: '缺少文件路径' }
    if (!fs.existsSync(filePath)) return { ok: false, error: '文件不存在：' + filePath }
    ensureDir()
    const output = path.join(workDir, 'parsed-' + Date.now() + '.json')

    let parsed = null
    let lastError = ''
    for (const python of PYTHON_CANDIDATES) {
      const run = await runParser(python, scriptPath, filePath, output)
      if (run.ok && fs.existsSync(output)) {
        try {
          parsed = JSON.parse(fs.readFileSync(output, 'utf8'))
          fs.rmSync(output, { force: true })
          break
        } catch (error) { lastError = '结果读取失败：' + error.message }
      } else {
        lastError = run.error || '解析失败'
        // 解析器自身报错（不是环境问题）就不用再换解释器了
        if (/缺少「数据源表」|没找到表头/.test(lastError)) break
      }
    }
    if (!parsed || !parsed.summary) return { ok: false, error: lastError || '解析失败（需要 Python + openpyxl）' }

    const rows = parsed.rows || []
    const written = store.upsertRows(rows)
    const days = parsed.summary.days || []
    store.recordImport({
      source: path.basename(filePath),
      rows: written,
      days: days.length,
      note: meta.note || '',
    })
    log('[profit] 导入 ' + path.basename(filePath) + ' → ' + written + ' 行，覆盖 ' + days.length + ' 天')
    return { ok: true, ...parsed.summary, written, file: filePath }
  }

  /** 扫描目录并导入缺失的日期 */
  async function autoImport(dir) {
    const listing = listReportFiles(dir)
    if (listing.error) return { ok: false, error: listing.error, files: [] }
    if (!listing.files.length) return { ok: false, error: '目录里没有 xlsx 文件', files: [] }
    // 从最新文件开始，导入所有能读的（通常只有 1-3 个文件）
    const results = []
    for (const file of listing.files.slice(0, 6)) {
      const result = await importFile(file.path, { note: 'auto' })
      results.push({ file: file.name, ...result })
    }
    const totalRows = results.reduce((sum, item) => sum + (item.written || 0), 0)
    return { ok: true, dir: listing.dir, files: listing.files.length, imported: results.filter((item) => item.ok).length, rows: totalRows, results }
  }

  return { listReportFiles, importFile, autoImport }
}
