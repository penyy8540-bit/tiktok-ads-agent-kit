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

const versions = ['202309', '202409', '202410', '202501']
const pats = [
  ['GET', '/finance/V/settlements', { query: { page_size: 5 } }],
  ['GET', '/finance/V/transactions', { query: { page_size: 5 } }],
  ['POST', '/finance/V/settlements/search', { method: 'POST', body: { page_size: 5 } }],
  ['GET', '/finance/V/orders', { query: { page_size: 5, create_time_ge: now - 86400, create_time_lt: now } }],
  ['POST', '/finance/V/order/settlements/query', { method: 'POST', body: { order_ids: ['577002386306210333'] } }],
  ['GET', '/finance/V/order_settlements', { query: { order_id: '577002386306210333' } }],
]

for (const v of versions) {
  for (const [method, pat, opts] of pats) {
    const p = pat.replace('V', v)
    try {
      const d = await service.request(shop, p, { method, ...opts })
      console.log('✅✅ 可用!', method, p, '-> keys:', Object.keys(d?.data || {}).join(','))
    } catch (error) {
      const m = String(error.message || '')
      if (/Invalid path/i.test(m)) continue
      if (/Invalid API version/i.test(m)) continue
      if (/Invalid method/i.test(m)) { console.log('存在(方法不对)', p); continue }
      console.log('存在(其它)'.padEnd(12), method, p, '->', m.slice(0, 110))
    }
  }
}
store.close()
