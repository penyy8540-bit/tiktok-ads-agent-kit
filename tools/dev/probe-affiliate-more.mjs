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
    console.log('✅', label, '-> keys:', Object.keys(data?.data || {}).join(','))
    return data
  } catch (error) {
    console.log('❌', label, '->', String(error.message).slice(0, 150))
    return null
  }
}

// 1) 订单搜索加 filtering（看是否有联盟过滤能力）
for (const filtering of [
  { order_types: ['AFFILIATE'] },
  { affiliate_order: true },
  { is_affiliate: true },
  { order_source: 'AFFILIATE' },
]) {
  const data = await probe('search filtering=' + JSON.stringify(filtering), '/order/202309/orders/search', {
    method: 'POST',
    query: { page_size: 1 },
    body: { create_time_ge: now - 2 * 86400, create_time_lt: now, filtering },
  })
  if (data) console.log('   total:', data?.data?.total_count)
}

// 2) 订单详情批量接口
const firstOrder = (await service.request(shop, '/order/202309/orders/search', {
  method: 'POST', query: { page_size: 1 }, body: { create_time_ge: now - 2 * 86400, create_time_lt: now },
}))?.data?.orders?.[0]
if (firstOrder) {
  for (const [method, apiPath, body] of [
    ['POST', '/order/202309/orders/detail', { order_ids: [firstOrder.id] }],
    ['POST', '/order/202309/orders/details', { order_ids: [firstOrder.id] }],
    ['GET', '/order/202309/orders/detail', { order_ids: [firstOrder.id] }],
  ]) {
    await probe('detail ' + method + ' ' + apiPath, apiPath, { method, query: method === 'GET' ? { order_ids: firstOrder.id } : {}, body: method === 'POST' ? body : undefined })
  }
}
store.close()
