import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'

const db = new DatabaseSync(path.join(process.env.USERPROFILE, '.dsh', 'plugin-data', 'tiktok-shop', 'shop.db'))
const rows = db.prepare("SELECT order_id, affiliate, ad, status, amount FROM orders WHERE order_id IN ('577002386306210333','577002388377803522','577002386869623383')").all()
console.log('导入后标记状态：')
for (const row of rows) {
  console.log(`  ${row.order_id} | 达人=${row.affiliate} | 广告=${row.ad} | ${row.status} | £${row.amount}`)
}
const today = db.prepare(`
  SELECT COUNT(*) AS total, SUM(affiliate) AS affiliate, SUM(ad) AS ad
  FROM orders WHERE create_time >= ? AND create_time < ?
`).get(Math.floor(Date.UTC(2026, 11, 2) / 1000), Math.floor(Date.UTC(2026, 11, 3) / 1000))
console.log('今日：总', today.total, '| 达人', today.affiliate || 0, '| 广告', today.ad || 0)
db.close()
