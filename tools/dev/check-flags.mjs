import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync(path.join(process.env.USERPROFILE, '.dsh', 'plugin-data', 'tiktok-shop', 'shop.db'))
const row = db.prepare('SELECT SUM(affiliate) AS affiliate, SUM(ad) AS ad, COUNT(*) AS total FROM orders').get()
console.log('订单总数:', row.total, '| 达人标记:', row.affiliate || 0, '| 广告标记:', row.ad || 0)
const days = db.prepare(`
  SELECT date(create_time, 'unixepoch') AS day, COUNT(*) AS n, SUM(affiliate) AS aff, SUM(ad) AS ad
  FROM orders WHERE create_time >= 1796000000 GROUP BY day ORDER BY day DESC LIMIT 6
`).all()
for (const item of days) console.log(item.day, '| 订单', item.n, '| 达人', item.aff || 0, '| 广告', item.ad || 0)
db.close()
