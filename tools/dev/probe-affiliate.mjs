import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]

const candidates = [
  ['POST', '/affiliate_seller/202405/orders/search'],
  ['GET', '/affiliate_seller/202405/orders'],
  ['POST', '/affiliate_seller/202409/orders/search'],
  ['GET', '/affiliate_seller/202409/orders'],
  ['POST', '/affiliate_creator/202607/orders/search'],
  ['GET', '/affiliate_creator/202607/orders'],
  ['POST', '/order/202309/orders/affiliate'],
  ['GET', '/affiliate/202309/orders'],
  ['POST', '/affiliate/202309/orders/search'],
  ['GET', '/affiliate_seller/202312/order/list'],
]

for (const [method, apiPath] of candidates) {
  try {
    const data = await service.request(shop, apiPath, { method, query: { page_size: 5 }, body: method === 'POST' ? {} : undefined })
    console.log('✅ 存在且可用', method, apiPath, '-> keys:', Object.keys(data?.data || {}).join(','))
  } catch (error) {
    const message = String(error.message || error)
    const verdict = /Invalid path/i.test(message) ? '路径不存在'
      : /Invalid method/i.test(message) ? '✅ 存在（方法不对）'
      : /105005|not been granted|scope/i.test(message) ? '✅ 存在（缺权限）'
      : /required|Unexpected identifier|missing/i.test(message) ? '✅ 存在（缺参数）'
      : '其他'
    console.log(verdict.padEnd(18), method, apiPath, '->', message.slice(0, 100))
  }
}
store.close()
