import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]
const targetOrder = '576997552939375428'

// 1) 该订单的 buyer_message
const orderResp = await service.request(shop, '/order/202309/orders/search', {
  method: 'POST', query: { page_size: 50 }, body: { create_time_ge: 1795776574 - 3600, create_time_lt: 1795776574 + 7200 },
})
const target = (orderResp?.data?.orders || []).find((item) => String(item.id) === targetOrder)
console.log('目标订单 buyer_message:', JSON.stringify(target && target.buyer_message))
console.log('line_items 里有没有留言:')
const line = target && (target.line_items || [])[0]
if (line) {
  for (const key of Object.keys(line)) {
    if (/message|note|remark|memo|comment/i.test(key)) console.log('  ', key, '=', JSON.stringify(line[key]).slice(0, 200))
  }
}

// 2) 退换货列表里找该订单，检查所有字段里是否有备注文本
let token = ''
let found = null
for (let page = 0; page < 12 && !found; page += 1) {
  const resp = await service.request(shop, '/return_refund/202309/returns/search', {
    method: 'POST', query: { page_size: 50, ...(token ? { page_token: token } : {}) }, body: { page_size: 50 },
  })
  const list = resp?.data?.return_orders || []
  found = list.find((item) => String(item.order_id) === targetOrder) || null
  token = resp?.data?.next_page_token || ''
  if (!token) break
}
if (found) {
  console.log('')
  console.log('=== 退换货单全字段（找备注）===')
  for (const [key, value] of Object.entries(found)) {
    const text = JSON.stringify(value)
    if (text && text.length > 0 && text !== '""' && text !== 'null') {
      console.log('  ', key, '=', text.slice(0, 300))
    }
  }
}
store.close()
