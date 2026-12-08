import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]

const convId = '7716801622500229398'
const msgId = '7716803498856515606' // type=OTHER 的那条

for (const [method, p, opts] of [
  ['GET', '/customer_service/202309/conversations/' + convId + '/messages/' + msgId, {}],
  ['GET', '/customer_service/202309/messages/' + msgId, {}],
  ['GET', '/customer_service/202309/conversations/' + convId + '/messages', { query: { page_size: 10, locale: 'zh-CN' } }],
  ['GET', '/customer_service/202309/conversations/' + convId + '/messages', { query: { page_size: 10, need_translation: 'true' } }],
]) {
  try {
    const data = await service.request(shop, p, { method, ...opts })
    console.log('✅', method, p, JSON.stringify(opts), '->', JSON.stringify(data?.data || {}).slice(0, 300))
  } catch (error) {
    console.log('❌', method, p, '->', String(error.message).slice(0, 110))
  }
}
store.close()
