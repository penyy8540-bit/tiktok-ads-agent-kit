import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]
const orderId = process.argv[2] || '576997552939375428'

// 订单创建时间 1795776574 → 用时间窗搜回该订单，看是否有售后字段
const from = 1795776574 - 3600
const to = 1795776574 + 86400
const response = await service.request(shop, '/order/202309/orders/search', {
  method: 'POST',
  query: { page_size: 50 },
  body: { create_time_ge: from, create_time_lt: to },
})
const orders = response?.data?.orders || []
const target = orders.find((item) => String(item.id) === orderId)
console.log('时间窗内订单:', orders.length, '| 命中:', target ? '是' : '否')
if (target) {
  console.log('订单状态:', target.status)
  console.log('顶层字段:', Object.keys(target).join(', '))
  for (const key of Object.keys(target)) {
    if (/return|aftersale|after_sale|refund|evidence|image/i.test(key)) {
      console.log('  相关字段', key, '=', JSON.stringify(target[key]).slice(0, 400))
    }
  }
  console.log('')
  console.log('full 里是否有 return 字段:', JSON.stringify(target).toLowerCase().includes('return'))
}
store.close()
