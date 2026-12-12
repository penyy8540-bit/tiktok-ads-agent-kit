import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]
const targetOrder = process.argv[2] || '576997552939375428'

// 1) 本地库里有这个订单吗
const db = new DatabaseSync(path.join(dataDir, 'shop.db'))
db.exec('PRAGMA busy_timeout = 15000')
try {
  const row = db.prepare('SELECT order_id, status, create_time, amount, product_name FROM orders WHERE order_id = ?').get(targetOrder)
  console.log('本地订单:', row ? JSON.stringify(row) : '（不在本地库，可能超出 30 天同步范围）')
} catch (error) { console.log('查询失败:', error.message) }
db.close()

// 2) 翻页找这个订单的退换货
let token = ''
let found = null
let scanned = 0
for (let page = 0; page < 45 && !found; page += 1) {
  const response = await service.request(shop, '/return_refund/202309/returns/search', {
    method: 'POST',
    query: { page_size: 50, ...(token ? { page_token: token } : {}) },
    body: { page_size: 50 },
  })
  const list = response?.data?.return_orders || []
  scanned += list.length
  const hit = list.find((item) => String(item.order_id) === targetOrder)
  if (hit) { found = hit; break }
  token = response?.data?.next_page_token || ''
  if (!token || !list.length) break
}
console.log('扫描退换货单:', scanned, '| 命中:', found ? '是' : '否')
if (found) {
  console.log('')
  console.log('=== 该订单售后情况 ===')
  console.log('return_id:', found.return_id)
  console.log('状态:', found.return_status, '| 类型:', found.return_type)
  console.log('原因:', found.return_reason, '/', found.return_reason_text)
  console.log('退款:', found.refund_amount && found.refund_amount.refund_total, found.refund_amount && found.refund_amount.currency)
  console.log('创建时间:', new Date(found.create_time * 1000).toLocaleString('zh-CN'))
  console.log('卖家动作:', JSON.stringify(found.seller_next_action_response || {}).slice(0, 300))
  const line = (found.return_line_items || [])[0]
  if (line) console.log('商品:', String(line.product_name || '').slice(0, 50), '| 图:', line.product_image && line.product_image.url)
  console.log('')
  console.log('全部字段:', Object.keys(found).join(', '))
}
store.close()
