/**
 * 拉几个真实订单，dump 全部字段名和嵌套结构，找「达人名 / 视频or直播」。
 */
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
const response = await service.request(shop, '/order/202309/orders/search', {
  method: 'POST', query: { page_size: 50 },
  body: { create_time_ge: now - 10 * 86400, create_time_lt: now },
})
const orders = response?.data?.orders || []
console.log('拉取订单:', orders.length)

// 找达人/归因字段
const allKeys = new Set()
const findPaths = (node, prefix = '', out = []) => {
  if (!node || typeof node !== 'object') return out
  for (const [key, value] of Object.entries(node)) {
    allKeys.add(prefix + key)
    if (/affiliate|creator|influencer|kol|content_type|live|video|attribution|source|anchor|room/i.test(key)) {
      out.push(prefix + key + ' = ' + JSON.stringify(value).slice(0, 160))
    }
    if (value && typeof value === 'object') findPaths(value, prefix + key + '.', out)
  }
  return out
}
const hits = []
for (const order of orders.slice(0, 8)) findPaths(order, '', hits)
console.log('')
console.log('=== 达人/归因相关字段 ===')
for (const line of Array.from(new Set(hits)).slice(0, 40)) console.log(' ', line)
console.log('')
console.log('=== 所有顶层字段 ===')
console.log(Object.keys(orders[0] || {}).join(', '))

// 找一个带 affiliate 的订单，dump 它的 line_items 和 packages
const aff = orders.find((order) => order.affiliate || /affiliate/i.test(JSON.stringify(order)))
if (aff) {
  console.log('')
  console.log('=== 疑似达人订单完整结构（截断）===')
  console.log(JSON.stringify(aff, null, 1).slice(0, 3000))
}
store.close()
