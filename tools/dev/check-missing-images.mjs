import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync(path.join(process.env.USERPROFILE, '.dsh', 'plugin-data', 'tiktok-shop', 'shop.db'))
db.exec('PRAGMA busy_timeout = 20000')

const rows = db.prepare(`
  SELECT date(create_time, 'unixepoch', '+8 hours') AS d,
         COUNT(*) AS n,
         SUM(CASE WHEN COALESCE(image, '') = '' THEN 1 ELSE 0 END) AS no_img
  FROM orders
  GROUP BY d
  HAVING no_img > 0
  ORDER BY d DESC
  LIMIT 12
`).all()
console.log('缺图日期分布:')
for (const row of rows) console.log('  ', row.d, '| 订单', row.n, '| 缺图', row.no_img)

const sampleMissing = db.prepare(`
  SELECT order_id, seller_sku, substr(product_name, 1, 40) AS name, date(create_time, 'unixepoch', '+8 hours') AS d
  FROM orders WHERE COALESCE(image, '') = '' ORDER BY create_time DESC LIMIT 5
`).all()
console.log('')
console.log('缺图订单样例:')
for (const row of sampleMissing) console.log('  ', row.order_id, '| SKU', row.seller_sku, '|', row.name, '|', row.d)
db.close()
