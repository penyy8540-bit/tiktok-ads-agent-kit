import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]

const versions = ['202312', '202403', '202405', '202406', '202407', '202409', '202410', '202412', '202501', '202503', '202505', '202507', '202509', '202601']
const bases = ['/affiliate_seller', '/affiliate_creator']

for (const base of bases) {
  for (const v of versions) {
    const apiPath = `${base}/${v}/orders/search`
    try {
      const data = await service.request(shop, apiPath, { method: 'POST', query: { page_size: 5 }, body: {} })
      console.log(`✅✅ ${apiPath} -> keys: ${Object.keys(data?.data || {}).join(',')}`)
      console.log('   样本:', JSON.stringify(data?.data || {}).slice(0, 400))
    } catch (error) {
      const message = String(error.message || error)
      if (/Invalid path/i.test(message)) continue // 路径不存在，试下一个
      const brief = /Invalid API version/i.test(message) ? '版本不对'
        : /105005|not been granted|scope/i.test(message) ? '✅ 版本对！缺权限'
        : /required|Unexpected identifier|missing/i.test(message) ? '✅ 版本对！缺参数'
        : '其他'
      console.log(brief.padEnd(16), apiPath, '->', message.slice(0, 90))
    }
  }
}
store.close()
