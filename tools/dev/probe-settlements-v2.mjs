import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]
const orderId = '577002386306210333'

const versions = ['202309', '202312', '202405', '202409', '202410', '202412', '202501', '202503']
const suffixes = ['/order/settlements', '/orders/settlements', '/order_settlements', '/settlements/order', '/settlement']

for (const v of versions) {
  for (const suffix of suffixes) {
    const p = `/finance/${v}${suffix}`
    try {
      const d = await service.request(shop, p, { method: 'GET', query: { order_id: orderId } })
      console.log('✅✅ 找到!', p, '->', JSON.stringify(d?.data || {}).slice(0, 300))
    } catch (error) {
      const m = String(error.message || '')
      if (/Invalid path/i.test(m)) continue
      if (/Invalid API version/i.test(m)) {
        console.log('版本不对', p)
      } else if (/Invalid method/i.test(m)) {
        console.log('✅ 存在(方法不对)', p, m.slice(0, 80))
      } else {
        console.log('✅ 存在(其它)', p, '->', m.slice(0, 120))
      }
    }
  }
}
store.close()
