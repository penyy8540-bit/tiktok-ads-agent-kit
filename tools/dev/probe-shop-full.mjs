import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]
if (!shop) { console.log('没有授权店铺'); process.exit(1) }
console.log('店铺:', shop.sellerName, '/', shop.shopId)

async function test(label, fn) {
  try {
    const data = await fn()
    return { label, ok: true, data }
  } catch (error) {
    return { label, ok: false, error: String(error.message || error).slice(0, 110) }
  }
}

// 先拿一个有货的商品 ID
const products = await service.request(shop, '/product/202309/products/search', { method: 'POST', query: { page_size: 5 }, body: {} })
const first = (products?.data?.products || [])[0]
const productId = first ? String(first.id) : ''
const firstSku = first?.skus?.[0]?.id || ''

const results = []
results.push(await test('商品列表', async () => {
  const list = products?.data?.products || []
  return `${list.length} 个商品`
}))
if (productId) {
  results.push(await test('商品详情', async () => {
    const detail = await service.request(shop, `/product/202309/products/${productId}`)
    const product = detail?.data || {}
    return `${String(product.title || '').slice(0, 40)} · ${(product.skus || []).length} 个 SKU · 状态 ${product.status || '-'}`
  }))
  results.push(await test('库存查询', async () => {
    const inventory = await service.request(shop, '/product/202309/inventory/search', {
      method: 'POST',
      query: { page_size: 10 },
      body: { product_ids: [productId] },
    })
    const list = inventory?.data?.inventory || inventory?.data?.inventories || []
    return `${list.length} 条库存记录`
  }))
}
results.push(await test('结算单', async () => {
  const statements = await service.request(shop, '/finance/202309/statements', { query: { page_size: 10, sort_field: 'statement_time', sort_order: 'DESC' } })
  return `${(statements?.data?.statements || []).length} 条`
}))
results.push(await test('订单', async () => {
  const now = Math.floor(Date.now() / 1000)
  const orders = await service.request(shop, '/order/202309/orders/search', { method: 'POST', query: { page_size: 5 }, body: { create_time_ge: now - 30 * 86400, create_time_lt: now } })
  return `${(orders?.data?.orders || []).length} 个订单`
}))
results.push(await test('店铺经营数据(analytics)', async () => {
  const analytics = await service.request(shop, '/analytics/202309/shop/performance', {
    method: 'POST',
    body: { start_date_ge: new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10), end_date_lt: new Date().toISOString().slice(0, 10) },
  })
  return `返回字段: ${Object.keys(analytics?.data || {}).join(',').slice(0, 60)}`
}))
results.push(await test('客服会话', async () => {
  const conversations = await service.request(shop, '/customer_service/202309/conversations', { method: 'POST', query: { page_size: 5 }, body: {} })
  return `${(conversations?.data?.conversations || []).length} 个会话`
}))

console.log('\n接口\t\t结果\t说明')
console.log('-'.repeat(84))
for (const item of results) {
  console.log(`${item.label}\t${item.ok ? '✅' : '❌'}\t${item.ok ? item.data : item.error}`)
}
void firstSku
store.close()
