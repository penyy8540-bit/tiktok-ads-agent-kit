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

const attempts = [
  ['order v202407', '/order/202407/orders/search', { method: 'POST', query: { page_size: 5 }, body: { create_time_ge: now - 3 * 86400, create_time_lt: now } }],
  ['order v202412', '/order/202412/orders/search', { method: 'POST', query: { page_size: 5 }, body: { create_time_ge: now - 3 * 86400, create_time_lt: now } }],
  ['order v202501', '/order/202501/orders/search', { method: 'POST', query: { page_size: 5 }, body: { create_time_ge: now - 3 * 86400, create_time_lt: now } }],
  ['affiliate orders 202410', '/affiliate_seller/202410/orders/search', { method: 'POST', query: { page_size: 5 }, body: { create_time_ge: now - 7 * 86400, create_time_lt: now } }],
  ['affiliate orders 202412', '/affiliate_seller/202412/orders/search', { method: 'POST', query: { page_size: 5 }, body: { create_time_ge: now - 7 * 86400, create_time_lt: now } }],
  ['affiliate orders 202501', '/affiliate_seller/202501/orders/search', { method: 'POST', query: { page_size: 5 }, body: { create_time_ge: now - 7 * 86400, create_time_lt: now } }],
  ['affiliate creators', '/affiliate_seller/202410/creators', { method: 'POST', query: { page_size: 5 }, body: { page_size: 5 } }],
  ['affiliate creator list', '/affiliate_seller/202410/creator/list', { method: 'POST', query: { page_size: 5 }, body: { page_size: 5 } }],
  ['affiliate dashboard', '/affiliate_seller/202410/dashboard', { method: 'GET', query: { page_size: 5 } }],
  ['affiliate order attribution', '/order/202309/orders/attribution', { method: 'POST', query: {}, body: { order_ids: [] } }],
]

for (const [label, apiPath, options] of attempts) {
  try {
    const data = await service.request(shop, apiPath, options)
    const payload = data?.data || {}
    const text = JSON.stringify(payload)
    const keys = Array.isArray(payload) ? 'array' : Object.keys(payload).join(',')
    const hit = /creator|affiliate|content_type|live|video/i.test(text)
    console.log('✅', label, '| keys:', keys.slice(0, 120), '| 含达人/内容字段:', hit ? 'YES' : 'no')
    if (hit) {
      const sample = text.match(/"\w*(?:creator|nickname|content_type|live|video)\w*"\s*:\s*"[^"]{1,60}"/gi) || []
      for (const item of sample.slice(0, 6)) console.log('    ', item.slice(0, 140))
    }
  } catch (error) {
    console.log('❌', label, '|', String(error.message).match(/code=\d+[^,.]{0,70}/)?.[0] || String(error.message).slice(0, 80))
  }
}
store.close()
