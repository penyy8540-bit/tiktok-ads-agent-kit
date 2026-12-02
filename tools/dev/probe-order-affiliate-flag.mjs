import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]
const now = Math.floor(Date.now() / 1000)

const probe = async (label, body, query = { page_size: 1 }) => {
  try {
    const response = await service.request(shop, '/order/202309/orders/search', { method: 'POST', query, body })
    const orders = response?.data?.orders || []
    console.log('✅', label, '-> 返回', orders.length, '单, total=', response?.data?.total_count)
    return orders[0]
  } catch (error) {
    console.log('❌', label, '->', String(error.message).slice(0, 200))
    return null
  }
}

// 1) 试 order_type 过滤，看允许的值
await probe('order_type=AFFILIATE', { create_time_ge: now - 7 * 86400, create_time_lt: now, order_type: 'AFFILIATE' })
await probe('order_type=INVALID_X', { create_time_ge: now - 7 * 86400, create_time_lt: now, order_type: 'INVALID_X' })

// 2) 试其它可能的过滤参数
await probe('is_affiliate_order=true', { create_time_ge: now - 7 * 86400, create_time_lt: now, is_affiliate_order: true })

// 3) 订单详情接口（单条）看有没有更多字段
const first = (await service.request(shop, '/order/202309/orders/search', {
  method: 'POST', query: { page_size: 1 }, body: { create_time_ge: now - 2 * 86400, create_time_lt: now },
}))?.data?.orders?.[0]
if (first) {
  console.log('')
  console.log('=== 订单详情接口探测（订单 ' + first.id + '）===')
  for (const p of ['/order/202309/orders/' + first.id, '/order/202309/orders/' + first.id + '/detail']) {
    try {
      const d = await service.request(shop, p, {})
      const keys = Object.keys(d?.data || {})
      console.log('✅', p, '-> keys:', keys.slice(0, 30).join(','))
    } catch (error) {
      console.log('❌', p, '->', String(error.message).slice(0, 120))
    }
  }
}
store.close()
