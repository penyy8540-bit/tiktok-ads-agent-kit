import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync(path.join(process.env.USERPROFILE, '.dsh', 'plugin-data', 'tiktok-shop', 'shop.db'))
db.exec('PRAGMA busy_timeout = 15000')

const now = Math.floor(Date.now() / 1000)
const since30 = now - 30 * 86400

const total = db.prepare('SELECT COUNT(*) n FROM orders WHERE create_time >= ?').get(since30)
const affiliate = db.prepare('SELECT COUNT(*) n, ROUND(SUM(amount),2) gmv FROM orders WHERE create_time >= ? AND affiliate = 1').get(since30)
const ad = db.prepare('SELECT COUNT(*) n FROM orders WHERE create_time >= ? AND ad = 1').get(since30)
console.log('近 30 天订单:', total.n)
console.log('  达人订单(affiliate=1):', affiliate.n, '| GMV', affiliate.gmv)
console.log('  广告订单(ad=1):', ad.n)

// orders 表有没有可以关联视频/达人的字段
const cols = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name)
console.log('orders 列:', cols.join(','))

// 结算流水里的佣金字段（达人出单的权威来源）
try {
  const stmt = db.prepare("SELECT COUNT(*) n FROM statement_transactions WHERE affiliate_commission > 0").get()
  console.log('结算流水里佣金>0 的订单数:', stmt.n)
} catch (error) {
  console.log('statement_transactions 不可用:', String(error.message).slice(0, 80))
}
db.close()
