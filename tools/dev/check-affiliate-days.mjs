import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'

const db = new DatabaseSync(path.join(process.env.USERPROFILE, '.dsh', 'plugin-data', 'tiktok-shop', 'shop.db'))
const rows = db.prepare(`
  SELECT date(create_time, 'unixepoch') AS day, COUNT(*) AS total,
         SUM(affiliate) AS affiliate, SUM(ad) AS ad
  FROM orders
  WHERE create_time >= 1794000000
  GROUP BY day ORDER BY day DESC LIMIT 25
`).all()
console.log('日期        订单数  达人  广告')
for (const row of rows) {
  console.log(`${row.day}  ${String(row.total).padStart(5)}  ${String(row.affiliate || 0).padStart(4)}  ${String(row.ad || 0).padStart(4)}`)
}
db.close()
