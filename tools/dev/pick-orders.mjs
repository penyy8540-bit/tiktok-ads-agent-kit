import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync(path.join(process.env.USERPROFILE, '.dsh', 'plugin-data', 'tiktok-shop', 'shop.db'))
db.exec('PRAGMA busy_timeout = 15000')
const rows = db.prepare("SELECT order_id, seller_sku, product_name, amount, create_time FROM orders WHERE cancelled = 0 AND sample = 0 AND create_time >= 1797200000 ORDER BY create_time DESC LIMIT 8").all()
for (const row of rows) console.log(row.order_id, '|', row.seller_sku, '|', String(row.product_name || '').slice(0, 30), '|', row.amount, '|', new Date(row.create_time * 1000).toISOString().slice(0, 10))
db.close()
