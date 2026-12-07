import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'

const db = new DatabaseSync(path.join(process.env.USERPROFILE, '.dsh', 'plugin-data', 'tiktok-shop', 'shop.db'))
const rows = db.prepare(`
  SELECT date(create_time, 'unixepoch') AS day, COUNT(*) AS n, ROUND(SUM(amount), 2) AS gmv
  FROM orders WHERE create_time >= 1796000000
  GROUP BY day ORDER BY day DESC LIMIT 10
`).all()
for (const row of rows) console.log(row.day, '|', row.n, '单 | GMV', row.gmv)
db.close()
