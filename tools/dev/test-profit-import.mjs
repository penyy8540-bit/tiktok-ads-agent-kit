import path from 'node:path'
import { createProfitStore } from '../../lib/profit-store.js'
import { createProfitImport, DEFAULT_REPORT_DIR } from '../../lib/profit-import.js'

const dataDir = path.join(process.env.USERPROFILE, '.dsh', 'plugin-data', 'tiktok-ads')
const store = createProfitStore(dataDir)
const importer = createProfitImport({ dataDir, store, log: (m) => console.log(m) })

const listing = importer.listReportFiles(DEFAULT_REPORT_DIR)
console.log('扫描目录:', listing.dir)
console.log('找到文件:', listing.files.length)
for (const file of listing.files.slice(0, 4)) {
  console.log('  ', file.name, Math.round(file.size / 1024) + 'KB', new Date(file.mtime).toLocaleDateString())
}

const first = listing.files[0]
if (first) {
  const result = await importer.importFile(first.path)
  console.log('导入结果:', JSON.stringify({ ok: result.ok, written: result.written, days: (result.days || []).length, gmv: result.revenueExTax, profit: result.grossProfit, error: result.error }))
}

const overview = store.overview({})
console.log('KPI:', JSON.stringify({
  rows: overview.totals.rows,
  days: overview.totals.dayCount,
  skus: overview.totals.skuCount,
  gmv: Math.round(overview.totals.revenueExTax),
  profit: Math.round(overview.totals.grossProfit),
  adSpend: Math.round(overview.totals.adSpend),
}))
console.log('按天(前3):', JSON.stringify(overview.byDay.slice(0, 3)))
console.log('SKU 毛利Top3:', overview.bySku.slice(0, 3).map((s) => s.sku + ' $' + Math.round(s.grossProfit) + ' 毛利率' + (s.grossMargin * 100).toFixed(1) + '%').join(' | '))
console.log('末次导入:', JSON.stringify(overview.lastImport))
store.close()
