/**
 * 探查订单原始字段：达人名 / 视频 or 直播归因 / 联盟信息。
 */
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const db = new DatabaseSync(path.join(dataDir, 'shop.db'))
db.exec('PRAGMA busy_timeout = 15000')

// 1) 本地存的 payment_json 有什么字段
const rows = db.prepare('SELECT order_id, payment_json, affiliate FROM orders WHERE affiliate = 1 ORDER BY create_time DESC LIMIT 3').all()
console.log('本地达人订单数:', db.prepare('SELECT COUNT(*) AS n FROM orders WHERE affiliate = 1').get().n)
for (const row of rows) {
  console.log('')
  console.log('订单', row.order_id, '| affiliate', row.affiliate)
  let payment = null
  try { payment = JSON.parse(row.payment_json || 'null') } catch { /* ignore */ }
  console.log('payment 字段:', payment ? Object.keys(payment).join(', ') : '(空)')
  const text = JSON.stringify(payment || {})
  console.log('payment 片段:', text.slice(0, 600))
}
const columns = db.prepare('PRAGMA table_info(orders)').all().map((row) => row.name)
console.log('')
console.log('orders 表列:', columns.join(', '))
db.close()
