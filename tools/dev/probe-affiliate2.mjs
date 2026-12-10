import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]

async function probe(label, apiPath, options) {
  try {
    const data = await service.request(shop, apiPath, options)
    const keys = Object.keys(data?.data || {})
    const arrayKey = keys.find((k) => Array.isArray(data.data[k]))
    const sample = arrayKey ? data.data[arrayKey][0] : null
    console.log('✅', label, '-> keys:', keys.join(','), '| 条数:', arrayKey ? data.data[arrayKey].length : 0)
    if (sample) console.log('   样本:', JSON.stringify(sample).slice(0, 700))
    return data
  } catch (error) {
    console.log('❌', label, '->', String(error.message).match(/code=\d+[^.]*?[.:]/)?.[0] || String(error.message).slice(0, 110))
    return null
  }
}

console.log('=== 联盟订单（POST + page_size）===')
await probe('affiliate_seller orders POST', '/affiliate_seller/202410/orders/search', {
  method: 'POST', query: { page_size: 10 }, body: { page_size: 10 },
})

console.log('')
console.log('=== 达人物料/视频 ===')
await probe('affiliate_creator videos POST', '/affiliate_creator/202410/videos', {
  method: 'POST', query: { page_size: 10 }, body: { page_size: 10 },
})
await probe('affiliate_creator videos GET+qs', '/affiliate_creator/202410/videos', { query: { page_size: 10 } })
for (const p of [
  '/affiliate_seller/202410/videos',
  '/affiliate_seller/202410/videos/search',
  '/affiliate_seller/202410/creator/videos',
  '/affiliate_seller/202410/contents',
]) {
  await probe('POST ' + p, p, { method: 'POST', query: { page_size: 10 }, body: { page_size: 10 } })
}
store.close()
