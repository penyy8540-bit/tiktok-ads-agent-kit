import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'

const db = new DatabaseSync(path.join(process.env.USERPROFILE, '.dsh', 'plugin-data', 'tiktok-shop', 'shop.db'))
const now = Math.floor(Date.now() / 1000)
const today = Math.floor(Date.UTC(2026, 11, 2) / 1000)

console.log('=== 今日（2026-12-02）===')
const t = db.prepare(`
  SELECT COUNT(*) AS total,
         SUM(CASE WHEN sample = 1 THEN 1 ELSE 0 END) AS sample,
         SUM(CASE WHEN amount = 0 THEN 1 ELSE 0 END) AS zero
  FROM orders WHERE create_time >= ? AND create_time < ?
`).get(today, today + 86400)
console.log('总单:', t.total, '| 寄样(标记):', t.sample, '| 金额0:', t.zero)

console.log('=== 近 7 天 ===')
const w = db.prepare(`
  SELECT COUNT(*) AS total,
         SUM(CASE WHEN sample = 1 THEN 1 ELSE 0 END) AS sample,
         SUM(CASE WHEN amount = 0 THEN 1 ELSE 0 END) AS zero
  FROM orders WHERE create_time >= ?
`).get(now - 7 * 86400)
console.log('总单:', w.total, '| 寄样(标记):', w.sample, '| 金额0:', w.zero)

// 不一致的样本
const bad = db.prepare(`
  SELECT order_id, amount, sample, status_code FROM orders
  WHERE create_time >= ? AND ((sample = 1 AND amount > 0) OR (sample = 0 AND amount = 0))
  LIMIT 8
`).all(now - 7 * 86400)
console.log('不一致样本数:', bad.length)
for (const row of bad) console.log('  ', row.order_id, '金额', row.amount, '寄样', row.sample, '状态', row.status_code)
db.close()
