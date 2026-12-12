import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]

// 取最近订单，看 buyer_message / 备注类字段
const now = Math.floor(Date.now() / 1000)
const response = await service.request(shop, '/order/202309/orders/search', {
  method: 'POST', query: { page_size: 20 }, body: { create_time_ge: now - 5 * 86400, create_time_lt: now },
})
const orders = response?.data?.orders || []
console.log('订单数:', orders.length)
const withMessage = orders.filter((item) => String(item.buyer_message || '').trim())
console.log('带 buyer_message 的订单:', withMessage.length)
for (const item of withMessage.slice(0, 5)) {
  console.log('  ', item.id, '| 留言:', String(item.buyer_message).slice(0, 120))
}
if (orders[0]) {
  console.log('')
  console.log('字段里和留言/备注相关的:')
  for (const key of Object.keys(orders[0])) {
    if (/message|note|remark|memo/i.test(key)) console.log('  ', key, '=', JSON.stringify(orders[0][key]).slice(0, 160))
  }
}
store.close()
