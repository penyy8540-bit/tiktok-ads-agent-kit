import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync(path.join(process.env.USERPROFILE, '.dsh', 'plugin-data', 'tiktok-shop', 'shop.db'))
db.exec('PRAGMA busy_timeout = 15000')

// 清掉刚才测试用的 6 笔订单的假达人名/来源（避免留在真实数据里）
const ids = [
  '577012735822175059', '577012727205697810', '577012727232043096',
  '577012734587869961', '577012734273428411', '577012729217063460',
]
const placeholders = ids.map(() => '?').join(',')
const result = db.prepare(`UPDATE orders SET creator_name = '', content_type = '' WHERE order_id IN (${placeholders})`).run(...ids)
console.log('清理测试达人数据:', result.changes, '行')
console.log('剩余带达人名的订单:', db.prepare("SELECT COUNT(*) AS n FROM orders WHERE COALESCE(creator_name,'') != ''").get().n)
db.close()
