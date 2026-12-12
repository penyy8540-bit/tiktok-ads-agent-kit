import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync(path.join(process.env.USERPROFILE, '.dsh', 'plugin-data', 'tiktok-shop', 'shop.db'))
db.exec('PRAGMA busy_timeout = 15000')

// 清掉刚才用测试样例导入的假数据（备注文本是真的，但图片是编的，不能留）
const result = db.prepare("UPDATE return_orders SET evidence_images = '[]', customer_note = '' WHERE evidence_images LIKE '%test-evidence%'").run()
console.log('清理测试数据行数:', result.changes)

const sample = db.prepare('SELECT order_id, customer_note, evidence_images FROM return_orders WHERE order_id = ?').get('576997552939375428')
console.log('清理后:', JSON.stringify(sample))
db.close()
