import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'

const db = new DatabaseSync(path.join(process.env.USERPROFILE, '.dsh', 'plugin-data', 'tiktok-shop', 'shop.db'))
const now = Math.floor(Date.now() / 1000)
const from = now - 7 * 86400
console.log('=== 近 7 天状态分布（订单展示页 KPI 依据）===')
const rows = db.prepare(`
  SELECT status_code, status, COUNT(*) AS n FROM orders
  WHERE create_time >= ? GROUP BY status_code, status ORDER BY n DESC
`).all(from)
for (const row of rows) console.log(`  ${row.status_code} ${row.status} -> ${row.n} 单`)
const active = db.prepare(`SELECT COUNT(*) n FROM orders WHERE create_time >= ? AND status_code BETWEEN 111 AND 122`).get(from).n
const awaiting = db.prepare(`SELECT COUNT(*) n FROM orders WHERE create_time >= ? AND status_code = 111`).get(from).n
console.log('')
console.log('111~122（进行中，含已送达）:', active)
console.log('仅 111（真正的待发货）:', awaiting)
db.close()
