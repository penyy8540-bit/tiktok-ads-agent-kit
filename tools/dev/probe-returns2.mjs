import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]
const orderId = process.argv[2] || '576997552939375428'

// 1) 拉一页，看完整字段
const list = await service.request(shop, '/return_refund/202309/returns/search', {
  method: 'POST', query: { page_size: 5 }, body: { page_size: 5 },
})
const orders = list?.data?.return_orders || []
console.log('退换货单数:', orders.length, '| total_count:', list?.data?.total_count)
const first = orders[0]
if (first) {
  console.log('')
  console.log('=== 退换货单顶层字段 ===')
  console.log(Object.keys(first).join(', '))
  console.log('')
  console.log('=== line_item 字段 ===')
  const line = (first.return_line_items || [])[0]
  if (line) console.log(Object.keys(line).join(', '))
  console.log('')
  console.log('=== 完整 JSON（前 2500 字符）===')
  console.log(JSON.stringify(first, null, 1).slice(0, 2500))
}

// 2) 试按订单过滤
console.log('')
console.log('=== 按 order_id 过滤测试 ===')
for (const [label, body] of [
  ['body.order_id', { page_size: 10, order_id: orderId }],
  ['body.filtering.order_id', { page_size: 10, filtering: { order_id: orderId } }],
]) {
  try {
    const response = await service.request(shop, '/return_refund/202309/returns/search', { method: 'POST', query: { page_size: 10 }, body })
    const list2 = response?.data?.return_orders || []
    console.log(label, '-> 条数', list2.length, '| 订单号:', list2.map((r) => r.order_id).join(','))
  } catch (error) {
    console.log(label, '-> ERR', String(error.message).slice(0, 90))
  }
}

// 3) 退换货详情（含凭证图片）
console.log('')
console.log('=== 详情接口 ===')
const returnId = first ? first.return_id : ''
for (const [method, p] of [
  ['GET', '/return_refund/202309/returns/' + returnId],
  ['POST', '/return_refund/202309/returns/detail'],
  ['GET', '/return_refund/202309/returns/detail?return_id=' + returnId],
]) {
  try {
    const response = await service.request(shop, p, { method, query: method === 'GET' ? { return_id: returnId } : { return_id: returnId }, body: method === 'POST' ? { return_id: returnId } : undefined })
    console.log('✅', method, p.slice(0, 70), '-> keys:', Object.keys(response?.data || {}).join(','))
    console.log('   ', JSON.stringify(response?.data || {}).slice(0, 700))
  } catch (error) {
    console.log('❌', method, p.slice(0, 70), '->', String(error.message).match(/code=\d+/)?.[0] || '')
  }
}
store.close()
