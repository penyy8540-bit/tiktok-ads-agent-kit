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

async function probe(label, apiPath, options) {
  try {
    const data = await service.request(shop, apiPath, options)
    const keys = Object.keys(data?.data || {})
    const first = data?.data?.[keys.find((k) => Array.isArray(data.data[k])) || keys[0]]
    console.log('✅', label, '-> keys:', keys.join(','), '| 样本:', JSON.stringify(Array.isArray(first) ? first[0] : first).slice(0, 220))
  } catch (error) {
    console.log('❌', label, '->', String(error.message).match(/code=\d+[^.]*/)?.[0] || String(error.message).slice(0, 90))
  }
}

// 联盟达人视频/素材相关端点
await probe('affiliate seller videos', '/affiliate_seller/202410/videos', { query: { page_size: 5 } })
await probe('affiliate seller creators', '/affiliate_seller/202410/creators', { query: { page_size: 5 } })
await probe('affiliate seller content', '/affiliate_seller/202410/content/list', { query: { page_size: 5 } })
await probe('affiliate seller orders', '/affiliate_seller/202410/orders/search', { method: 'POST', body: { page_size: 5 } })
await probe('affiliate creator videos', '/affiliate_creator/202410/videos', { query: { page_size: 5 } })
// 店铺自己的视频（内容中心）
await probe('shop videos', '/product/202309/videos', { query: { page_size: 5 } })
await probe('content videos', '/content/202409/videos', { query: { page_size: 5 } })
store.close()
