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
    console.log('✅', label, '-> keys:', Object.keys(data?.data || {}).join(','))
    console.log('   ', JSON.stringify(data?.data || {}).slice(0, 500))
    return data
  } catch (error) {
    console.log('❌', label, '->', String(error.message).slice(0, 180))
    return null
  }
}

console.log('店铺:', shop.sellerName, shop.shopId)

// 1) 会话列表（几种方法都试）
await probe('GET conversations', '/customer_service/202309/conversations', { query: { page_size: 10 } })
await probe('POST conversations', '/customer_service/202309/conversations', { method: 'POST', body: { page_size: 10 } })
await probe('GET conversations/search', '/customer_service/202309/conversations/search', { query: { page_size: 10 } })
await probe('POST conversations/search', '/customer_service/202309/conversations/search', { method: 'POST', body: { page_size: 10 } })

// 2) 其他可能路径
await probe('GET conversations/list', '/customer_service/202309/conversations/list', { query: { page_size: 10 } })
await probe('GET buyer_conversations', '/customer_service/202309/buyer_conversations', { query: { page_size: 10 } })

store.close()
