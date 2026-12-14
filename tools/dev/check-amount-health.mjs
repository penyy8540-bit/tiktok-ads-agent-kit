import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync(path.join(process.env.USERPROFILE, '.dsh', 'plugin-data', 'tiktok-shop', 'shop.db'))
db.exec('PRAGMA busy_timeout = 20000')

const total = db.prepare('SELECT COUNT(*) AS n FROM orders').get().n
const zero = db.prepare('SELECT COUNT(*) AS n FROM orders WHERE COALESCE(amount, 0) = 0').get().n
const sample = db.prepare('SELECT COUNT(*) AS n FROM orders WHERE sample = 1').get().n
const noImg = db.prepare("SELECT COUNT(*) AS n FROM orders WHERE COALESCE(image, '') = ''").get().n
console.log('订单总数:', total)
console.log('金额=0:', zero)
console.log('标记寄样:', sample)
console.log('缺图片:', noImg)

const days = db.prepare(`
  SELECT date(create_time, 'unixepoch', '+8 hours') AS d,
         COUNT(*) AS n,
         SUM(CASE WHEN COALESCE(amount, 0) = 0 THEN 1 ELSE 0 END) AS zero_n
  FROM orders WHERE create_time >= 1796600000
  GROUP BY d ORDER BY d DESC LIMIT 5
`).all()
for (const row of days) console.log(row.d, '| 订单', row.n, '| 金额0', row.zero_n)
db.close()
