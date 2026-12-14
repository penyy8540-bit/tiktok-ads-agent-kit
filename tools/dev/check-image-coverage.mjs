import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync(path.join(process.env.USERPROFILE, '.dsh', 'plugin-data', 'tiktok-shop', 'shop.db'))
db.exec('PRAGMA busy_timeout = 15000')

const rows = db.prepare(`
  SELECT date(create_time, 'unixepoch', '+8 hours') AS d,
         COUNT(*) AS n,
         SUM(CASE WHEN COALESCE(image, '') != '' THEN 1 ELSE 0 END) AS with_img
  FROM orders
  WHERE create_time >= 1796600000
  GROUP BY d
  ORDER BY d DESC
  LIMIT 6
`).all()
for (const row of rows) console.log(row.d, '| 订单', row.n, '| 有图', row.with_img)
db.close()
