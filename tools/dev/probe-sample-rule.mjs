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
const fromSec = now - 2 * 86400

// 拉今天+昨天的真实订单，对比三个判定口径
const orders = []
let token = ''
for (let page = 0; page < 6; page += 1) {
  const response = await service.request(shop, '/order/202309/orders/search', {
    method: 'POST',
    query: { page_size: 100, ...(token ? { page_token: token } : {}) },
    body: { create_time_ge: fromSec, create_time_lt: now },
  })
  const batch = response?.data?.orders || []
  orders.push(...batch)
  token = response?.data?.next_page_token || ''
  if (!token || batch.length < 100) break
}

console.log('样本订单数:', orders.length)
let amountZero = 0
let isSample = 0
let isRefundable = 0
let typeSample = 0
let both = 0
const samples = []
for (const order of orders) {
  const amount = Number(order.payment?.total_amount || 0)
  const zero = amount === 0
  if (zero) amountZero += 1
  if (order.is_sample_order) isSample += 1
  if (order.is_refundable_sample) isRefundable += 1
  if (order.order_type === 'SELLER_FUND_FREE_SAMPLE') typeSample += 1
  if (zero && order.is_sample_order) both += 1
  if (samples.length < 6 && (zero || order.is_sample_order || order.is_refundable_sample)) {
    samples.push({
      id: String(order.id).slice(-6),
      amount,
      is_sample_order: order.is_sample_order,
      is_refundable_sample: order.is_refundable_sample,
      order_type: order.order_type,
      status: order.status,
    })
  }
}
console.log('金额 = 0:', amountZero)
console.log('is_sample_order = true:', isSample)
console.log('is_refundable_sample = true:', isRefundable)
console.log('order_type = SELLER_FUND_FREE_SAMPLE:', typeSample)
console.log('金额0 且 is_sample_order:', both)
console.log('')
console.log('样本对照:')
for (const item of samples) console.log(' ', JSON.stringify(item))
store.close()
