import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]

// 1) 订单行里有没有图片字段
const now = Math.floor(Date.now() / 1000)
const response = await service.request(shop, '/order/202309/orders/search', {
  method: 'POST', query: { page_size: 5 }, body: { create_time_ge: now - 3 * 86400, create_time_lt: now },
})
const order = (response?.data?.orders || [])[0]
if (order) {
  console.log('=== 订单 line_item 完整字段 ===')
  const line = (order.line_items || [])[0]
  console.log(JSON.stringify(line, null, 1).slice(0, 1200))
}

// 2) 商品库里有图片吗
const db = new DatabaseSync(path.join(dataDir, 'shop.db'))
const cols = db.prepare('PRAGMA table_info(shop_products)').all().map((c) => c.name)
console.log('')
console.log('shop_products 列:', cols.join(','))
const sample = db.prepare('SELECT * FROM shop_products LIMIT 1').get()
if (sample) console.log('样本:', JSON.stringify(sample).slice(0, 400))
db.close()

// 3) 商品接口的图片字段
const products = await service.request(shop, '/product/202309/products/search', { method: 'POST', query: { page_size: 1 }, body: {} })
const product = (products?.data?.products || [])[0]
if (product) {
  console.log('')
  console.log('=== 商品接口字段 ===')
  console.log('keys:', Object.keys(product).join(', '))
  console.log('main_images:', JSON.stringify(product.main_images || product.images || '').slice(0, 300))
}
store.close()
